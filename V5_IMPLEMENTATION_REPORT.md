# D-CONNECT V5 — merged implementation report

Date: 2026-11-27

## Merge strategy

- Base: `dconnect-app-v5-prepared-1(1).zip` (131 archive entries; 97 extracted source files).
- Feature source: `D-CONNECT-V5-Implementation-Checkpoint.zip` plus the current continuation working copy containing the dispatch-concurrency hardening pass.
- The base tree was copied first. Feature-only files were added and selected changed files were merged. Base-only `lib/matching.ts` and `tests/unit/matching.test.ts` were preserved. Existing UI shell, themes, PWA assets, components, language files and original Admin page were retained; Rider/Captain pages received the feature actions while retaining their existing styling.
- `CaptainProfile` is the single canonical Prisma model; no `DriverProfile` model or alias is introduced. The existing `RIDER` / `CAPTAIN` / `ADMIN` role names remain.
- Original source ZIPs were not modified.

## Implemented in this merged working tree

1. Added Captain approval/service-area/penalty profile and Admin APIs; protected progressive dispatch with 10/20/35 km tiers, 25-second offers and transaction-time eligibility rechecks.
2. Fixed `locationInput` to accept and validate `accuracyM` (0–100 m), matching the Captain UI and persistence route.
3. Added booking GPS validation and server-side no-fallback route distance. A booking without pickup GPS/service area is rejected instead of remaining invisible to dispatch.
4. Added `dispatchExpiresAt`, configurable request timeout, EXPIRED lifecycle status and worker cleanup for overdue or legacy GPS-missing requests.
5. Added a durable 12-state `BookingFlowState` while retaining the legacy status field as a compatibility projection. Added `BookingAuditLog` and transactionally recorded lifecycle events.
6. Moved OTP verification to the Captain's `startTrip` action when transitioning ARRIVED/WAITING → IN_PROGRESS. Completion no longer acts as the OTP check.
7. Separated `OTP_HMAC_SECRET` and `OTP_ENCRYPTION_SECRET` from `SESSION_SECRET`; `CRON_SECRET` remains dedicated to worker authentication.
8. Rider cancellation is allowed after Captain acceptance and while the Captain is arriving, but not after arrival. Captain cancellation uses its separate reasons and penalty ledger.
9. Added Admin complete and reassign API actions and UI controls, plus Admin audit-history retrieval/display.
10. Retained scheduled booking validation and Rider-side overlap/buffer checks, error boundaries, mobile-aware request timeouts, polling/reconnect handling, themes and document-validation helpers.
11. Fixed dispatch radius progression to advance one ring at a time rather than jumping directly to 35 km when no offer is reserved.

## Important preserved limitations / not implemented

- `lib/documents.ts` and its unit tests are preserved, but the source does not contain secure KYC document upload/private storage/Admin review UI.
- The base tree has a lifecycle rules helper; this merge adds persisted lifecycle states and route actions. A full product acceptance test is still required for every transition and Admin recovery path.
- Chained dispatch (finishing <=5 minutes and <=2 km), scheduled reminders, global Captain schedule reservation, push notifications and map-pin pickup confirmation are not implemented.
- Admin Captain approval/penalty dashboard is incomplete; APIs exist.

## Verification performed in this working copy

- TypeScript/TSX syntax transpilation: 77/77 files, 0 syntax diagnostics. Syntax-only; not a semantic typecheck.
- A global `tsc --noEmit` attempt exited with 515 diagnostics because React/Next/Prisma/Zod/Node packages and generated Prisma types are absent (`node_modules` is not installed). The output is not a valid semantic verdict; unresolved modules also create cascading JSX/implicit-any diagnostics.
- Unit tests: 80/80 PASS using TypeScript `transpileModule` into a temporary CommonJS directory and Node's built-in test runner. This is not `npm run test:unit`.
- `bash -n scripts/verify.sh`: PASS.
- JSON/package/config and Prisma schema validation: NOT RUN with the actual dependency-backed toolchain.
- `npm install`, `npm run typecheck`, `npm run lint`, `npm run build`, Prisma Client generation, PostgreSQL migration, database concurrency tests, integration tests and real Android-browser checks: NOT RUN / BLOCKED because `node_modules`, Prisma CLI, package lock and a disposable PostgreSQL database are not available in this environment.

## Manual environment/deployment checks required

Set `DATABASE_URL`, `SESSION_SECRET`, `OTP_HMAC_SECRET`, `OTP_ENCRYPTION_SECRET`, `CRON_SECRET`, `GOOGLE_MAPS_SERVER_KEY`, `CAPTAIN_CANCEL_PENALTY_AMOUNT`, `BOOKING_REQUEST_TIMEOUT_MINUTES`, `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD`. Keep each secret distinct and server-only.

After deploying to a disposable test database, validate/generate Prisma, apply the migrations, seed an Admin, and test: Rider booking with GPS allowed/denied; missing GPS rejection; offer expiry and 10→20→35 km progression; concurrent dispatch workers; simultaneous Captain accepts; GPS accuracy/freshness rejection; OTP correct/wrong/expired/lockout/start-trip; Rider cancellation before and after acceptance; Captain penalty lock/settlement; Admin complete/reassign; request timeout; audit history; scheduled booking conflict; and phone browser 2G/3G/4G/background/reconnect behavior.

No database migration, GitHub push, merge or deployment was performed in this work session. This ZIP is a development merge checkpoint, not a production-ready release.
