# Backend Lifecycle Audit

Method: read the actual Prisma schema, `lib/dutyFlow.ts`, `app/api/bookings/**`, `app/api/cron/dispatch`, location and admin routes, migrations and tests. Code was executed only through the pure unit tests (see TEST_RESULTS.md); route behaviour was reviewed by reading, not by running.

## 1. States: source matches the authoritative interpretation — no rename needed
`BookingFlowState` (Prisma enum, `lib/dutyFlow.ts` FlowState, migration 0002) has exactly 12 values:
10 operational — REQUESTED, DISPATCHING, OFFERED, ACCEPTED, ARRIVING, ARRIVED, WAITING, IN_PROGRESS, RETURNING, COMPLETED — plus 2 terminal-only — CANCELLED, EXPIRED.
In code `TERMINAL = [COMPLETED, CANCELLED, EXPIRED]`: COMPLETED is both the 10th operational state and a state with no outgoing transitions. This is the "mismatch" with the 10+2 wording; it is a naming difference only, not a defect. New test `lifecycleMatrix` asserts the Prisma enum equals the 12 states.

`Booking.status` (5 values: REQUESTED, ACCEPTED, COMPLETED, CANCELLED, EXPIRED) is a compatibility projection of `flowState`:
REQUESTED/DISPATCHING/OFFERED -> REQUESTED; ACCEPTED/ARRIVING/ARRIVED/WAITING/IN_PROGRESS/RETURNING -> ACCEPTED; COMPLETED, CANCELLED, EXPIRED map to themselves. Now defined once as `legacyStatusOf`.
`lib/transitions.ts` is a legacy 4-state adapter (no live route uses it; kept with its tests).

## 2. Transition table (from `RULES` in lib/dutyFlow.ts)
| Event | From | Actor (owner rule) | To |
|---|---|---|---|
| startDispatch | REQUESTED | SYSTEM | DISPATCHING |
| offer | DISPATCHING | SYSTEM | OFFERED |
| decline / offerExpired | OFFERED | offered Captain / SYSTEM | DISPATCHING |
| accept | OFFERED | offered Captain | ACCEPTED |
| startArriving | ACCEPTED | assigned Captain | ARRIVING |
| arrive | ARRIVING | assigned Captain | ARRIVED |
| startWaiting | ARRIVED | assigned Captain | WAITING |
| startTrip (OTP) | ARRIVED, WAITING | assigned Captain | IN_PROGRESS |
| startReturn | IN_PROGRESS (ROUND_TRIP only) | assigned Captain | RETURNING |
| complete | IN_PROGRESS (ONE_WAY) / RETURNING (ROUND_TRIP) | assigned Captain | COMPLETED |
| adminComplete | ACCEPTED..RETURNING | ADMIN | COMPLETED |
| captainCancel | ACCEPTED | assigned Captain (+penalty) | CANCELLED |
| release | ACCEPTED, ARRIVING | assigned Captain | DISPATCHING (**no API action maps to it**) |
| reassign | OFFERED..WAITING | ADMIN | DISPATCHING |
| cancel | any live state | RIDER (own booking, only REQUESTED..ARRIVING) / ADMIN (any live) | CANCELLED |
| expire | REQUESTED, DISPATCHING, OFFERED | SYSTEM (cron) | EXPIRED |

## 3. Verified (pure logic, executed)
New exhaustive test iterates every state x event x actor x owner/stranger x trip type (12 states x 17 events x 4 actors x 2 ownership cases x 2 trip types = 3,264 combinations) and proves: terminal states never APPLY; each actor APPLIES only its own events and gets FORBIDDEN_ROLE otherwise; non-owner Riders/Captains never APPLY; Rider cancel is rejected from ARRIVED onward; one-way trips cannot enter RETURNING and round trips cannot complete before RETURNING; trip start only from ARRIVED/WAITING; every APPLIED transition that clears the Captain projects back to REQUESTED and every completion/cancel/expiry leaves status ACCEPTED (so the DB unique slot is freed in the same UPDATE).
Mutation check: removing the ownership check makes the ownership test fail (good). Removing the explicit TERMINAL guard did NOT fail any test, because the `from` lists already exclude terminal states — the guard is redundant defence-in-depth, behaviour is unchanged.

## 4. Route-level review (read only, NOT executed)
- Every mutation runs in a transaction that first takes `pg_advisory_xact_lock(hashtext('dispatch-booking:<id>'))`, re-reads the row, calls `applyEvent`, then writes with a compare-and-set `updateMany` whose `where` repeats the expected `flowState` (+ owner id). `count !== 1` -> 409 "Booking changed". Audit row is written in the same transaction. Good.
- Lock order is always booking lock, then Captain lock (accept, Captain cancel, cron reserveOffer): no cycle is possible.
- Out-of-order/duplicate requests: same-actor repeats of an event that already took effect are NOOP (200, nothing written, so no double penalty and no second audit row); different-actor or illegal ones are 409.
- **Fixed** — OTP verification happened before the ownership/state check (see CLOUD_VERIFICATION_REPORT change 1).
- Invalid transitions return `409 "Action not allowed (<CODE>)"`; role mismatches 403; bad input 400; rate limit 429; lockout 423.
- Observation: expiry in the cron worker is by app-server clock; accept also uses app clock (`expiresAt > now`), consistent with each other.

## 5. Gaps that need an owner decision (not changed)
- `release` exists in the state machine but no API action maps to it: a Captain can cancel only from ACCEPTED (penalty, booking is CANCELLED rather than re-dispatched) and after ARRIVING can only ask Admin to reassign.
- Captain cancellation ends the booking (CANCELLED). If the intent is to re-dispatch the Rider's request, that is a business change.
- Disabling or rejecting a Captain mid-duty takes them offline but leaves their booking ACCEPTED/active (see SECURITY_AUDIT.md O4).
- Scheduled bookings: a Captain with an accepted future scheduled booking counts as BUSY (status ACCEPTED) and cannot take new NOW offers. Existing rule, now also enforced by the DB index.
