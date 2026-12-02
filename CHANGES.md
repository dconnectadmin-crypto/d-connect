# Change list (vs. D-CONNECT-V5-CLOUD-VERIFIED-PARTIAL.zip)

No file was deleted. No GitHub workflow, Captain/Rider/Admin UI file, asset, or existing migration/test was modified.

## Modified (9)
- CLOUD_VERIFICATION_REPORT.md
- README.md
- SECURITY_AUDIT.md
- app/api/admin/captains/[id]/penalty/route.ts
- app/api/bookings/[id]/route.ts
- app/api/bookings/route.ts
- lib/dutyFlow.ts
- package.json
- prisma/schema.prisma

## Added (15)
- BACKEND_LIFECYCLE_AUDIT.md
- DATABASE_TRANSACTION_AUDIT.md
- MIGRATION_SAFETY.md
- TEST_RESULTS.md
- docs/proposed-workflows/db-setup.migrate-deploy.yml.txt
- prisma/migrations/202611280000_active_captain_assignment_unique/migration.sql
- reports/env.txt
- reports/integration-skipped-2026-11-28.log
- reports/otp-server-stubbed-2026-11-28.log
- reports/unit-full-2026-11-28.log
- tests/integration/db.concurrency.test.ts
- tests/server/otp.test.ts
- tests/unit/lifecycleMatrix.test.ts
- tests/unit/migrationSafety.test.ts
- CHANGES.md

## Untouched (115 files)
Every other file from the received ZIP is byte-identical, including all of app/**/page.tsx, components/**, public/**, android-assets/**, .github/**, .env.example, prisma/seed.ts, prisma/migrations/2026112700*, tests/unit/* (existing), tests/integration/api.int.test.ts.

## Exact remaining blockers / owner decisions
See CLOUD_VERIFICATION_REPORT.md (BLOCKED items) and SECURITY_AUDIT.md O1–O10. The final ZIP's SHA-256 cannot be stored inside the ZIP; it is in the accompanying D-CONNECT-V5-COMPLETE-CLOUD-REPAIR.zip.sha256 file and in the hand-off message.

## 2026-12-01 — Captain GPS / availability race fix
- Added `POST` and `DELETE /api/location/online` for explicit Captain availability changes.
- GPS `POST /api/location` now updates coordinates only when the Captain is already online and still eligible; a GPS ping can no longer switch an offline Captain back online.
- Availability and location writes use a transaction with a conditional profile-row update. This serializes a late GPS ping against Go Offline: either the ping completes before Offline and is then deleted, or it is rejected after Offline.
- Updated Captain UI to activate availability explicitly before starting the GPS watcher, and to use the dedicated Offline endpoint.
- Added HTTP integration assertions for GPS-not-enabling-online and late-GPS-after-offline rejection. These require a running app and PostgreSQL and have not been executed in this environment.

\n## 2026-12-01 — Captain release / reassignment action\n- Exposed the existing `release` lifecycle event through the booking API for the assigned Captain in ACCEPTED and ARRIVING states.\n- Added Captain UI controls to request reassignment before pickup; the action clears the assignment, returns the booking to dispatch, resets dispatch radius/deadline and withdraws any prior offers.\n- No cancellation penalty is applied; the action is recorded in the booking audit log as `release`.\n- Full route/database integration remains to be executed with PostgreSQL.\n