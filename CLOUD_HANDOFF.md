# D.CONNECT V5 — Cloud Completion Handoff

## Handoff objective
Use this ZIP as the source snapshot for the next engineering pass. Complete the backend lifecycle/transaction audit, then run the real dependency-backed TypeScript, Prisma, PostgreSQL integration, and production-build checks. Return one corrected ZIP plus a precise test report.

## Product and project constraints
- Product is a DRIVER-ONLY ride/booking platform: riders book a Driver/Captain. Do not introduce vehicle availability/breakdown dispatch logic.
- Preserve existing routes, API response contracts, booking data, dispatch transitions, and current UI features unless a demonstrated defect requires a minimal compatible fix.
- Preserve the 10 operational booking lifecycle states represented by the current source. Read the actual enums/state machine in this ZIP before changing names or transitions; do not assume a different lifecycle from old notes.
- Captain KYC approval and service-area eligibility must be enforced server-side before going online/accepting offers.
- Dispatch radius is progressive 10 → 20 → 35 km from rider pickup; do not hard-code city names.
- GPS accuracy acceptance threshold: 100 m. Do not fabricate GPS, distance, routes, or ETA. Missing Maps configuration must fail safely rather than use an unverified distance fallback.
- Pickup OTP is 4 digits and must be checked at the correct trip-start transition.
- Preserve cancellation reasons, penalty-lock behavior, scheduled booking rules, admin reassignment/completion behavior, and audit logging already present in source.
- Keep secrets out of source control and ZIP. Use a disposable test database only; never run migrations or tests against production.
- Do not push, merge, deploy, create branches, or modify GitHub workflows without explicit owner approval.
- This is a Next.js Web/PWA project, not a native Android APK project.

## Required cloud work — in this order
1. Inspect the complete source tree and report the baseline commit/SHA if Git metadata is available. Do not delete or replace unrelated files.
2. Install dependencies from the repository's declared package manager and generate/verify the lockfile only if consistent with the existing package configuration. Record exact Node/npm versions.
3. Run full TypeScript typecheck and lint. Fix actual errors without weakening strictness or hiding diagnostics.
4. Run Prisma schema validation and client generation using the declared Prisma version.
5. Review every lifecycle API transition and transaction boundary for authorization, compare-and-set/conditional updates, idempotency, race conditions, rollback behavior, and terminal-state protection.
6. Validate migration safety on a disposable PostgreSQL instance: schema migration from a clean database and, where possible, upgrade from a representative existing database. Confirm indexes/constraints and preflight behavior. Never delete user data to make a migration pass.
7. Run unit, integration, concurrency/race, and API tests. Include duplicate booking, duplicate offer, captain assignment, OTP attempts/consumption, cancellation, expiry, reassignment, and simultaneous requests.
8. Run the production build. Report any environment-only blockers separately from code failures.
9. Re-audit Captain mobile UI, dispatch offer, OTP, active trip, and completion screens for regressions. Keep existing functionality and responsive accessibility.
10. Produce one final ZIP with source, README, `.env.example`, migration notes, test reports, security report, feature matrix, exact source ZIP SHA-256, and a list of changed files. Exclude `node_modules`, `.env*` secrets, build caches, and credentials.

## Verification honesty
The source owner previously attempted dependency installation in an environment with unavailable npm registry DNS; no `node_modules` or generated lockfile was created there. No PostgreSQL server, `psql`, Docker/Podman, or `DATABASE_URL` was available in that environment. Therefore full build/typecheck and PostgreSQL migration/integration status are **NOT VERIFIED** in that environment. Do not label them PASS based on syntax transpilation or isolated pure-module tests.

## Owner approval boundary
Return findings and the completed ZIP for owner review. Do not perform GitHub push/merge or Vercel deployment without explicit approval.
