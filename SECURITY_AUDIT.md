# D-CONNECT V5 — merge security audit

Date: 2026-11-27

## Safeguards present in the merged source

- Session JWT signing remains on `SESSION_SECRET` only. OTP HMAC and OTP encryption now use two separate dedicated secrets; dispatch scheduler authentication uses `CRON_SECRET`.
- Captain GPS input validates `accuracyM` (0–100 m) and persists it. Captain acceptance rechecks active account, approval, online state, penalty lock, service area, fresh GPS and active-duty count inside the transaction.
- Dispatch offer creation rechecks Captain eligibility inside a transaction protected by booking and Captain advisory locks. The acceptance path uses the same lock order. Admin approval/service-area changes, account disable, penalty settlement and Captain cancellation use the same Captain lock to avoid dispatch/penalty races. Only one active offer per Captain and per booking is allowed by the transaction checks.
- Rider booking creation requires pickup coordinates, accuracy and service-area data; missing pickup GPS is rejected. The worker also expires old legacy requests that have no pickup GPS.
- NOW/SCHEDULED bookings receive a durable dispatch deadline. The trusted dispatch worker marks overdue unassigned requests EXPIRED and writes an audit event.
- Booking lifecycle state is stored in `Booking.flowState`; the legacy `Booking.status` remains as a compatibility projection. State changes and audit-log entries are written in the same transaction for accept, decline, trip stages, cancel, complete, reassign and timeout.
- OTP is checked before ARRIVED/WAITING can transition to IN_PROGRESS. OTP has 10-minute expiry, five failed attempts and a 15-minute lockout.
- Rider cancellation is allowed through ACCEPTED/ARRIVING and blocked after ARRIVED. Captain cancellation records a penalty ledger entry and locks the Captain when a positive penalty amount is configured. Admin can complete or reassign an assigned booking.
- Server-side Google Maps distance is authoritative. Missing provider key/result returns an error; client-supplied distance is not a fallback.
- API role/ownership checks, conditional updates, idempotency, rate limiting, no-store responses, security headers, error boundaries and mobile request cancellation/reconnect behavior are retained.

## Remaining risks / release blockers

1. The new additive migration has not been validated with Prisma CLI or applied to PostgreSQL in this session.
2. The new route code has syntax-checked, but dependency-backed TypeScript typecheck, Prisma Client generation and production build have not run.
3. Dispatch concurrency and acceptance race behavior still need PostgreSQL integration tests with two simultaneous workers and two simultaneous Captain accepts.
4. A trusted external scheduler must invoke `/api/cron/dispatch`; no scheduler is provisioned in this package.
5. Chained dispatch and scheduled reminder delivery/revalidation/reassignment are not implemented.
6. Pickup GPS is the Rider device location at submit time, not a confirmed pin for the typed pickup address.
7. KYC document validation helpers are preserved, but secure upload, private object storage, document access control and Admin review UI are not implemented.
8. Admin UI includes complete/reassign and audit history controls; a full Captain approval/penalty management dashboard remains incomplete.
9. Rate limiting is in-memory and not safe for multi-instance scale.
10. OTP secret rotation invalidates OTP ciphertext/hash material created with previous secrets; coordinate rotation and active OTP expiry.
11. Existing databases require backup and schema comparison before baseline resolution. Never blindly mark the baseline migration applied.

No database migration, GitHub push, merge or deployment was performed by this audit.


---

# Cloud audit addendum — 2026-11-28 (source-level; nothing below was verified against a running app or database)

## Fixed in this pass
| ID | Severity | Finding | Fix |
|---|---|---|---|
| F1 | Medium | **OTP oracle**: `startTrip` verified the OTP before checking that the caller owns the booking and that it is ARRIVED/WAITING. Any approved Captain who knew a booking id could distinguish a wrong OTP (422) from a correct one (409 NOT_OWNER), and those guesses were not counted toward lockout (the counter write is restricted to the assigned Captain). With the in-memory rate limit (30/min/user, per instance) a 4-digit code is guessable in hours. | Ownership/state checked first; only the assigned Captain on an ARRIVED/WAITING booking can reach OTP verification. |
| F2 | Medium | Duplicate-booking guard (no Idempotency-Key path) ran outside the lock; simultaneous requests could both insert. | Re-checked inside the per-rider advisory-lock transaction. |
| F3 | High (availability) | Admin penalty SETTLE/WAIVE threw `TypeError` when the last outstanding penalty was resolved, rolling back; a penalty-locked Captain could not be unlocked. | `Prisma.Decimal(0)` default. |
| F4 | Medium | No database backstop for one active assignment per Captain. | Partial unique index migration with preflight; P2002 -> 409. |

## Verified by reading (positive findings)
Server-side role checks via `authorize()` on every route, re-reading the user from the DB (disabled accounts lose access immediately); cron endpoint uses a 32+ char bearer secret with constant-time comparison; OTP stored as HMAC (booking-bound) + AES-256-GCM delivery ciphertext, separate secrets, fail-closed when unset or short; OTP never logged (no logging of it found) and returned only to the owning Rider with `Cache-Control: no-store`; OTP lib is `server-only` (not bundle-able client-side); no `process.env` use in any client page/component; session cookie httpOnly + sameSite=lax + secure in production; middleware blocks cross-origin state-changing API calls; Zod validation on all inputs; login uses a dummy bcrypt compare for unknown emails and per-IP/per-email limits; public registration only creates RIDER; HSTS/nosniff/frame-deny headers; API responses `no-store`.

## Open items — owner decisions (not changed to preserve behaviour/contracts)
- **O1 Rate limiting is in-memory** (per instance, reset on restart/serverless cold start). Login, booking, OTP and location throttles are therefore weak at scale. The persistent OTP attempt counter/lock (DB) is the real brute-force control. Use Redis/Upstash or DB-backed limits.
- **O2 OTP policy**: 4 digits, 5 attempts, 15-min lock; `pickupOtpAttempts` is not reset when the lock expires, so after a lock expires one wrong guess re-locks. Stricter than needed but safe; confirm intended.
- **O3 Non-owner responses**: a Rider/Captain acting on someone else's booking gets `409 Action not allowed (NOT_OWNER)` rather than 404, revealing that the id exists. IDs are unguessable cuids; low risk. Returning 404 would change the contract.
- **O4 Captain disabled/rejected mid-duty**: Admin disable/reject sets the Captain offline and deletes location but leaves their ACCEPTED booking in place (and the Rider still sees them). Needs a rule (auto-reassign? block disabling?).
- **O5 Captain location POST sets `online=true` on every update**, so an in-flight location update can flip a Captain back online right after they went offline.
- **O6 Post-arrival Captain exit**: no API for a Captain to release after ARRIVING; `release` event unused (see lifecycle audit).
- **O7 KYC**: approval status/service areas are enforced server-side, but secure document upload/storage/review UI is not implemented (`lib/documents.ts` helpers only). Release blocker for real KYC.
- **O8 Legacy modules**: `lib/matching.ts` (driver `vehicleCategory`/availability model) and `lib/transitions.ts` are not used by any route; kept untouched with their tests. Remove or document when convenient (they are the only place any vehicle-category concept appears; no breakdown/availability dispatch logic is used by live code).
- **O9 Workflows / lockfile**: `db-setup.yml` and `verify.yml` use `prisma db push`; there is no `package-lock.json` and dependencies use caret ranges, so installs are not reproducible. See MIGRATION_SAFETY.md. Not changed without approval.
- **O10 Misc**: idempotency records are never purged; offer expiry uses the app-server clock; `GOOGLE_MAPS_SERVER_KEY` absence correctly fails booking creation with 503 (no distance fallback).

## Not assessed (BLOCKED)
Dependency vulnerability audit (`npm audit` needs network), dynamic testing, client bundle inspection (needs `next build`), CSRF/CORS behaviour under a real browser.
