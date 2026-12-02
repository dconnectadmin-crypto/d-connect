# D-CONNECT V5 — merged development tree

D-CONNECT is a Driver/Captain-only booking platform: customers book a Driver/Captain, not a car ride. This merge keeps the original Next.js App Router structure, UI shell, branding, themes, language support, document-validation helpers, duty-flow helper and the original `lib/matching.ts` module. The added dispatch/booking features are integrated around the existing Rider/Captain/Admin roles.

## Runtime and setup

- Node.js 22+ and PostgreSQL are required.
- Copy `.env.example` to `.env` and set every required secret/provider value (see **Environment variables** below).
- Run `npm install`; commit the real generated `package-lock.json` after confirming it matches the deployed Node/npm toolchain.
- Run `npx prisma validate && npx prisma generate`.
- Fresh database: `npx prisma migrate deploy`.
- Existing database: back it up and compare its schema to the checked-in baseline before using `prisma migrate resolve --applied 202611270000_initial`. Never mark the baseline applied based only on the database name or table names.
- Run `npm run typecheck`, `npm run lint`, `npm run test:unit`, `npm run build` and database-backed integration tests before release.

## Integrated in this merged source

1. **Original tree preservation** — existing Admin/Rider/Captain pages, Shell/components, theme CSS, logos/PWA assets, language files, document validation helpers/tests, `dutyFlow.ts`, and `lib/matching.ts` are retained. Feature-specific files are added without deleting base-only files.
2. **Captain dispatch** — approval/service-area/penalty profile, protected dispatch worker, nearest-first pickup-centred 10/20/35 km rings, 25-second offers, offer expiry, Captain/booking advisory locks and eligibility rechecks inside the transaction. A Captain cannot receive multiple active offers or accept two active duties.
3. **GPS validation** — Captain location payload now validates and persists `accuracyM`; accuracy must be <=100 m and GPS must be no older than three minutes for dispatch/accept. Rider booking submission requires pickup GPS and a service-area label; missing GPS is rejected instead of leaving a booking silently undispatchable.
4. **Booking timeout** — booking creation stores a durable `dispatchExpiresAt`; the trusted dispatch worker expires unassigned requests at the deadline and cleans up legacy requests missing pickup GPS after a short grace period. Default timeout is 15 minutes and is configurable (5–60 minutes).
5. **Booking lifecycle** — database `flowState` tracks REQUESTED, DISPATCHING, OFFERED, ACCEPTED, ARRIVING, ARRIVED, WAITING, IN_PROGRESS, RETURNING, COMPLETED, CANCELLED and EXPIRED. The old `status` field remains as a compatibility projection for existing screens and API consumers. Lifecycle changes are written to `BookingAuditLog` in the same transaction.
6. **Pickup OTP** — four-digit OTP is HMAC-hashed and encrypted for Rider-only retrieval. It expires after 10 minutes and locks after five failed attempts for 15 minutes. The Captain must verify the OTP when moving ARRIVED/WAITING to IN_PROGRESS; completion no longer substitutes for trip-start verification.
7. **Cancellation and Admin recovery** — Rider may cancel through ACCEPTED/ARRIVING (not after arrival); Rider and Captain have separate three-reason lists. Captain cancellation records a penalty and locks the Captain when a positive penalty is configured. Admin can complete or reassign an assigned booking. Reassignment returns it to dispatch and writes an audit event.
8. **Scheduled bookings** — NOW/SCHEDULED, seven-day booking window and Rider-side interval conflict checks with standard/long-trip buffers. This does not yet reserve a global Captain calendar.
9. **Fare and security** — server-side Google Maps route distance is authoritative; client distance fallback is removed. Booking creation supports idempotency; mutations use conditional updates/transactions; role/ownership checks, rate limits, no-store responses and security headers are retained.
10. **Mobile resilience** — error boundaries, adaptive request timeouts, AbortController support, visibility-aware polling and reconnect refresh are included.

## Environment variables

For the Android-only staging/deployment checks and exact browser test sequence, see `MANUAL_DEPLOYMENT_CHECKLIST.md`.

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string |
| `SESSION_SECRET` | Session/JWT signing only; random, at least 32 characters |
| `OTP_HMAC_SECRET` | OTP verification HMAC key; distinct random secret, at least 32 characters |
| `OTP_ENCRYPTION_SECRET` | OTP delivery encryption key; another distinct random secret, at least 32 characters |
| `CRON_SECRET` | Protects dispatch worker calls; random, at least 32 characters |
| `GOOGLE_MAPS_SERVER_KEY` | Required server-side route distance/fare lookup; restrict to required APIs and server IPs where supported |
| `CAPTAIN_CANCEL_PENALTY_AMOUNT` | Business-approved positive penalty amount; `0` intentionally disables Captain cancellation |
| `BOOKING_REQUEST_TIMEOUT_MINUTES` | Optional 5–60 minute timeout; default 15 |
| `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD` | First Admin seed only |
| `INTEGRATION_BASE_URL` | Optional integration-test base URL |

Do not reuse the same secret value across session, OTP HMAC, OTP encryption and cron authentication. Keep all secrets server-side; never add them to `NEXT_PUBLIC_*` variables. Changing OTP secrets invalidates OTPs issued under the previous secret; allow active OTPs to expire or ask Riders to refresh them during a planned rotation.

## Scheduler

A trusted external scheduler must call `POST /api/cron/dispatch` with `Authorization: Bearer <CRON_SECRET>` repeatedly (for example every 10 seconds). The ZIP does not provision a scheduler. Do not call this endpoint from browser code and do not expose `CRON_SECRET` to the client.

## Not yet implemented / release blockers

- Chained dispatch (Captain finishing within five minutes and within two kilometres of the next pickup) is not integrated into the live worker.
- Scheduled reminders at 24h / 4h / every 15 minutes in the final two hours, scheduled Captain-calendar reservation, GPS revalidation and automatic reassignment are not implemented.
- The Rider pickup coordinate currently comes from the device GPS at booking submission; it is not a map-pin confirmation of the typed pickup address. A map-pin/geocoding confirmation flow is still required before relying on pickup precision.
- `lib/documents.ts` validation helpers and tests are preserved, but secure KYC upload, private object storage, document access authorization and Admin document review UI are not implemented in this source tree.
- Captain approval/service-area/penalty APIs exist; the existing Admin UI is preserved, but a complete Captain approval/penalty management dashboard is not yet integrated.
- Rate limiting remains in-memory and single-instance only. Dispatch uses straight-line GPS distance, not road ETA. Web Push/background notifications are not implemented.
- The new migration has not been applied to any database in this work session. Prisma generation, full typecheck, lint, production build, PostgreSQL concurrency tests, integration tests and real Android-browser testing remain required.

## Migration safety

The migration chain is additive for a fresh database. For an existing database with only the original four-state tables, back it up, verify it matches `202611270000_initial`, mark only that baseline applied, then deploy `202611270001_v5_core` and `202611270002_lifecycle_timeout_audit`. If the database already contains the V5 CaptainProfile/DispatchOffer/OTP/scheduling tables created by `db push`, verify the complete schema matches both the baseline and V5 core migration before marking both `202611270000_initial` and `202611270001_v5_core` applied; then deploy only `202611270002_lifecycle_timeout_audit`. If it is partially migrated, stop and reconcile manually. Do not run `prisma migrate resolve`, `prisma migrate dev`, or `prisma db push` against production without that comparison, a backup and an approved rollback plan.


## Cloud repair pass (2026-11-28) — read first
Verification status is in `CLOUD_VERIFICATION_REPORT.md` (honest PASS/BLOCKED table). Other reports: `BACKEND_LIFECYCLE_AUDIT.md`, `DATABASE_TRANSACTION_AUDIT.md`, `SECURITY_AUDIT.md` (see addendum), `TEST_RESULTS.md`, `MIGRATION_SAFETY.md`, `CHANGES.md`.
New scripts: `npm run test:server` (OTP logic; needs the react-server condition for `server-only`) and `npm run test:db` (needs `DCONNECT_TEST_DATABASE_URL` pointing at a disposable DB whose name contains "test" or "ci", after `npm run db:deploy`).
New migration `202611280000_active_captain_assignment_unique` has a fail-safe preflight; read MIGRATION_SAFETY.md before applying it anywhere. **This tree is not verified production-ready.**
