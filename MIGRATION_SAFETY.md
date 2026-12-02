# Migration Safety

## History (append-only, order verified statically by tests/unit/migrationSafety.test.ts)
1. `202611270000_initial` — User, Booking (status REQUESTED/ACCEPTED/COMPLETED/CANCELLED), indexes.
2. `202611270001_v5_core` — captain profile/location, dispatch offers, idempotency, penalties, scheduling and OTP columns.
3. `202611270002_lifecycle_timeout_audit` — `ALTER TYPE "BookingStatus" ADD VALUE 'EXPIRED'`, `BookingFlowState` enum, new Booking columns, **backfill** of `flowState` from `status`, `BookingAuditLog`.
4. **NEW** `202611280000_active_captain_assignment_unique` — partial unique index (below).
`migration_lock.toml` provider = postgresql. No existing migration was edited.
Compatibility note: migration 3 adds an enum value; PostgreSQL cannot use a newly added enum value inside the same transaction. Migration 4 only references 'ACCEPTED' (existing since migration 1), and a test asserts it never references 'EXPIRED'.

## The new migration
```sql
CREATE UNIQUE INDEX "Booking_one_active_assignment_per_captain_key"
  ON "Booking" ("captainId") WHERE "captainId" IS NOT NULL AND "status" = 'ACCEPTED';
```
- Exact names: table `"Booking"`, columns `"captainId"`, `"status"`, enum value `'ACCEPTED'`.
- Why `status = 'ACCEPTED'` and nothing else: every in-flight Captain state (ACCEPTED, ARRIVING, ARRIVED, WAITING, IN_PROGRESS, RETURNING) projects to status ACCEPTED; REQUESTED/DISPATCHING/OFFERED have no Captain; COMPLETED/CANCELLED/EXPIRED are history and are excluded, so historical rows are untouched. It mirrors the application's existing BUSY rule exactly.
- **Preflight**: a `DO $$` block runs first, finds Captains with more than one such booking and `RAISE EXCEPTION 'Migration aborted: ...'` (lists up to 20 Captain ids). The migration is then rolled back as a whole: nothing is deleted or changed. No UPDATE/DELETE/DROP/ALTER exists in the file (asserted by a test).
- Manual pre-check query is in the SQL file header.
- Lock/performance: `CREATE UNIQUE INDEX` (non-concurrent) takes a SHARE lock on "Booking" (blocks writes while it builds). Bookings is small relative to typical index build time, but for a large live table schedule a short maintenance window, or build it manually with `CREATE UNIQUE INDEX CONCURRENTLY` (cannot run inside Prisma's migration transaction) and then mark the migration applied.
- **Never executed**: BLOCKED (no PostgreSQL). Syntax and semantics were reviewed by hand only. First run it on a disposable database, then on a restored copy of staging data.
- Prisma drift: Prisma schema language cannot express partial indexes. A comment in schema.prisma documents the index. UNVERIFIED: whether `prisma migrate dev` / `db push` would propose dropping it. Do not accept a drop; deploy with `prisma migrate deploy`.

## db-setup.yml uses `prisma db push` — implications
(Not modified, per rules. It is a manual `workflow_dispatch` job against the REAL database via the `DATABASE_URL` secret.)
1. `db push` compares the live database to schema.prisma and mutates it directly. It does not write or read `_prisma_migrations`, so the real database has no migration history. Later `prisma migrate deploy` would then try to apply migrations 1–3 onto tables that already exist and fail, or require manual `migrate resolve --applied` for each.
2. Objects Prisma cannot model (the new partial unique index) are not created by `db push` at all, so a database created that way **would not have the new protection**; and a schema diff may try to remove such an index.
3. It cannot run the preflight or the migration-3 backfill (`flowState` from `status`) on an existing database that was created before V5.
4. It is "no data loss" only in the sense that it refuses destructive changes; it gives no audit trail or reviewable SQL.

### Proposed safe approach (text only; NOT applied; needs owner approval)
Replace the step `npx prisma db push --skip-generate` with:
```yaml
      - name: Show migration status (read-only)
        run: npx prisma migrate status
      - name: Apply reviewed migrations (never resets, never drops data)
        run: npx prisma migrate deploy
```
and keep validate/generate/seed. For a database ALREADY created with `db push`: first take a backup, diff it (`prisma migrate diff --from-url "$DATABASE_URL" --to-migrations prisma/migrations --shadow-database-url <disposable>`), run the preflight query from the migration header, and only then baseline with `prisma migrate resolve --applied <name>` for migrations 1–3 that match reality, and `migrate deploy` for the new one. Never run `migrate reset` or `db push --accept-data-loss` on a real database. A copy of the proposed workflow is in docs/proposed-workflows/db-setup.migrate-deploy.yml.txt (inactive: not under .github).

## `.github/workflows/verify.yml` (also not modified)
Also uses `prisma db push` for the disposable CI database, so CI would not exercise the new index. Proposed: replace step 7 with `npx prisma migrate deploy`, and add `npm run test:server` and `DCONNECT_TEST_DATABASE_URL=$DATABASE_URL npm run test:db`. The database name there (`dconnect_ci`) already satisfies the test safety guard.
`lockfile.yml` commits and pushes to a branch; it was not touched and not run.
