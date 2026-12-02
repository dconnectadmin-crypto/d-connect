# D-CONNECT V5 — Android-browser deployment checklist

This checklist is for the first deployment to a **staging/test environment**, not directly to production.

## 1. Environment variables

Set these in the hosting provider's server-side Environment Variables panel:

- `DATABASE_URL` — PostgreSQL connection string for the staging database.
- `SESSION_SECRET` — random secret, minimum 32 characters.
- `OTP_HMAC_SECRET` — a different random secret, minimum 32 characters.
- `OTP_ENCRYPTION_SECRET` — a third, different random secret, minimum 32 characters.
- `CRON_SECRET` — a fourth, different random secret, minimum 32 characters.
- `GOOGLE_MAPS_SERVER_KEY` — required server-side key for route distance/fare. Restrict it to the required Google Maps API and server use.
- `CAPTAIN_CANCEL_PENALTY_AMOUNT` — approved amount in the application's currency. Use `0` only if Captain cancellation is intentionally disabled.
- `BOOKING_REQUEST_TIMEOUT_MINUTES` — optional; default `15`, allowed range `5` to `60`.
- `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD` — only for first Admin seeding.

Never prefix these secrets with `NEXT_PUBLIC_`, never put them in browser code, and never reuse the same value for session, OTP and cron secrets.

## 2. Deployment / database actions

1. Deploy to staging with a staging-only database.
2. Run `npx prisma validate` and `npx prisma generate` in the deployment/build environment.
3. Inspect the current database schema and migration history. For an empty database, run `npx prisma migrate deploy`.
4. For an existing database, back it up and follow the baseline instructions in README before applying migrations. Do not guess whether a migration was already applied.
5. Seed the first Admin only if the database has no Admin yet.
6. Configure a trusted scheduler to call `POST /api/cron/dispatch` repeatedly (suggested interval: 10 seconds) with `Authorization: Bearer <CRON_SECRET>`. Do not call it from the browser.
7. Confirm hosting build logs show Prisma generation, typecheck, tests and Next.js production build passing before promoting the deployment.

## 3. Android Chrome checks

- Open the staging site over HTTPS; geolocation does not work on an ordinary non-secure production origin.
- Rider: allow location and submit a booking; verify pickup GPS and accuracy are captured.
- Rider: deny location or use a device state with no GPS; verify booking is blocked with a clear message, not left waiting forever.
- Captain: approve the account and assign the exact pickup service-area label; allow location and go online.
- Captain: test poor GPS accuracy (>100 m) and stale GPS (>3 minutes); both must prevent acceptance.
- Dispatch: verify nearest-first offers, 10 km → 20 km → 35 km expansion, 25-second expiry, and no duplicate active offers when two worker calls overlap.
- Captain: accept an offer; verify another simultaneous acceptance cannot create a second active duty.
- Trip: verify ACCEPTED → ARRIVING → ARRIVED; retrieve the Rider's OTP; wrong/expired OTP must not start the trip; correct OTP must move ARRIVED/WAITING → IN_PROGRESS.
- Trip: verify one-way completion and round-trip IN_PROGRESS → RETURNING → COMPLETED.
- Cancellation: verify Rider can cancel after acceptance/before arrival; Rider cancellation after ARRIVED must be rejected. Verify Captain cancellation creates the configured penalty and blocks new offers/acceptance until settled or waived.
- Admin: verify Admin Complete, Reassign Captain, cancellation and audit history.
- Timeout: leave a NOW request unaccepted; verify it becomes EXPIRED at the configured deadline. Verify legacy requests with missing pickup GPS are cleaned up.
- Scheduling: create overlapping and non-overlapping scheduled bookings; verify the seven-day limit and 2h/8h buffers.
- Mobile resilience: test slow 3G/2G, briefly disconnect/reconnect, switch tabs/background the browser, and confirm requests time out/cancel cleanly and polling resumes without duplicate requests.
- Theme/language: check light/dark themes, Tamil/English switch, layout on a narrow Android screen.

## 4. Do not promote until

- Prisma migration has succeeded on a staging database.
- Full TypeScript typecheck, lint, unit tests, production build and database integration tests pass.
- Dispatch/accept concurrency tests pass against PostgreSQL.
- The Android Chrome checks above pass.
- KYC document upload/private storage/Admin review is implemented and security-tested if KYC is required for launch; the current merged tree only preserves document-validation helpers.
