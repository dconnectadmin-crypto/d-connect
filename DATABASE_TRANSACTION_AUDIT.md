# Database & Transaction Audit

Scope: schema, 4 migrations, every `$transaction` in `app/api/**`. Reviewed by reading; **no statement was executed against PostgreSQL** (BLOCKED). New DB tests are authored (tests/integration/db.concurrency.test.ts) but have never run.

## Mechanisms in place (all pre-existing unless marked NEW)
| Concern | Protection | Assessment |
|---|---|---|
| Duplicate booking (idempotent client) | `IdempotencyRecord` unique (userId, route, key), created in the booking transaction; loser rolls back whole transaction then replays the stored response | Sound |
| Duplicate booking (no key) | 120 s same pickup+destination check | **Was racy** (outside the lock). NEW: re-checked inside the per-rider advisory lock |
| Simultaneous Captain accept / double accept | booking advisory lock + offer CAS (`status OFFERED, expiresAt > now`) + booking CAS (`REQUESTED/OFFERED/captainId null`); `count !== 1` -> rollback/409 | Sound |
| One Captain, two active assignments | Captain advisory lock + BUSY count (`status ACCEPTED`) | App-level only. NEW: partial unique index `Booking_one_active_assignment_per_captain_key`; unique violation -> 409 BUSY |
| Duplicate/conflicting offers | unique (bookingId, captainId); `reserveOffer` rechecks "no live offer for booking" and "no live offer for Captain" under both locks | Sound; no DB-level "one live OFFERED offer per booking/Captain" (deliberately not added: expired-but-unmarked rows would make a unique index throw inside the cron worker) |
| Offer expiry vs accept | accept requires `expiresAt > now` in both the read and the CAS; cron marks EXPIRED, then resets booking under the booking lock | Sound |
| Admin reassign | one transaction: CAS on flowState, captain cleared, status projection REQUESTED, live offers WITHDRAWN, audit row | Sound; rolls back as a unit |
| Captain cancel + penalty | one transaction: booking CAS, ledger insert, `penaltyDue` increment, `penaltyLocked`, `online=false`, audit | Sound. Penalty amount is read from `CAPTAIN_CANCEL_PENALTY_AMOUNT` and the route fails 503 before any write if unset |
| Penalty settle/waive | Captain lock + ledger CAS + recompute outstanding | **Bug fixed** (TypeError on last penalty -> permanent rollback) |
| OTP issuance | read then CAS on previous `pickupOtpHash`; loser gets 409 "retry" | Sound (not under the booking lock, CAS covers it) |
| OTP attempts | read-modify-write under booking advisory lock; update also CAS-guarded on current attempts and restricted to assigned Captain in ARRIVED/WAITING | Sound after reorder fix |

## Observations / residual risks
- `hashtext()` is 32-bit and shared by booking keys, Captain ids, Rider ids and the constant 7001. Collisions only cause extra waiting, never incorrect results.
- `reserveOffer` on `moved.count !== 1` deletes the offer row it just created and commits; fine.
- Cron loops (`expire`, offer reset) run each booking in its own transaction; a crash mid-loop leaves earlier items committed and later ones for the next run (idempotent).
- Idempotency records expire at 24 h (`expiresAt`, indexed) but no purge job exists; table grows unbounded.
- Timestamps for offer expiry come from the app server clock, not the database clock.
- Booking creation catch-all returns 500 for any non-conflict error (acceptable; details not leaked).
- `Booking.status` and `flowState` are two columns kept consistent only by application code; no CHECK constraint ties them. A CHECK was not added (would need a data preflight against production history).

## New tests authored (NOT executed — BLOCKED, need disposable PostgreSQL)
index exists with exact predicate; 4 racing writers -> exactly one active assignment (P2002 for the rest); history rows unaffected and slot reusable after completion/reassignment; 5-way double-accept CAS -> one winner; 4 racing duplicate offers -> one row; accept vs expire at the expiry boundary; failed interactive transaction leaves nothing behind; 3 racing same-key booking creations -> one booking; advisory-lock serialized counter (8 concurrent increments = 8); migration preflight aborts on conflicting data and changes nothing.
Safety: needs `DCONNECT_TEST_DATABASE_URL` (not `DATABASE_URL`) whose database name contains "test" or "ci"; cleans up its own rows.
