# D-CONNECT V5 — Cloud Verification Report (pass 2, 2026-11-28)

**Overall: NOT production-ready. Full verification is incomplete.** This environment still has no npm registry access and no PostgreSQL,
so dependency-backed checks (install, full typecheck, lint, Prisma, build, DB and HTTP integration) could not run.
Source-level audit, five code fixes, a new migration and new tests were completed. Everything below is labelled honestly.

## Environment
- Node v22.23.5, npm 10.9.9 (project engine `node >=22`: satisfied). Owner's stated target Node 24 / npm 11: not available here.
- Global tsx 4.23.12, global TypeScript 6.0.3 (project declares ^5.7.2, so it was used only for a targeted check, see below).
- `curl https://registry.npmjs.org/` -> `Could not resolve host`. No psql/postgres/initdb/docker/podman. No `pg` client library.

## Status table
| # | Check | Status | Exact command / evidence |
|---|---|---|---|
| 1 | Dependency install | BLOCKED | `npm install --no-audit --no-fund` -> timeout (exit 124); registry DNS unresolved. No node_modules, no package-lock.json. |
| 2 | Full TypeScript typecheck | BLOCKED | `npm run typecheck` needs next/react/@prisma/client/zod types. |
| 2b | Targeted strict typecheck (partial) | PASS (partial) | `tsc -p <temp tsconfig>` (TS 6.0.3, `strict`, @types/node) over lib/dutyFlow.ts, tests/unit/{lifecycleMatrix,migrationSafety,dutyFlow,transitions}.test.ts -> exit 0. Does NOT cover routes, Prisma-typed code or the new DB test. |
| 3 | Lint | BLOCKED | needs eslint-config-next |
| 4 | Prisma validate | BLOCKED | Prisma CLI not installable |
| 5 | Prisma generate | BLOCKED | same |
| 6 | PostgreSQL migration deploy (incl. new index migration) | BLOCKED | no PostgreSQL. The new SQL was reviewed by hand only; it has never been executed. |
| 7 | Unit tests | PASS | `tsx --test tests/unit/*.test.ts` -> 95 tests, 95 pass, 0 fail, 0 skipped (80 existing + 15 new). Log: reports/unit-full-2026-11-28.log |
| 8 | OTP logic tests | PASS (with caveat) | `tsx --conditions=react-server --test tests/server/otp.test.ts` -> 7/7 pass. Run with a throw-away local stub of the `server-only` package (not shipped); in a real install the package resolves normally. |
| 9 | HTTP integration tests (existing) | BLOCKED | need running app + PostgreSQL + Google Maps key. 11 existing tests skipped (skipped is not passed). |
| 10 | DB constraint/concurrency/rollback tests (new) | BLOCKED | `npm run test:db` — 10 tests authored, all skipped without `DCONNECT_TEST_DATABASE_URL`. Never executed. |
| 11 | Next.js production build | BLOCKED | `next` not installed |
| 12 | Captain UI regression | NOT RUN (static check only) | No browser/build. Static grep of app/captain/page.tsx confirms: online/offline toggle, GPS states, offer list with Accept/Decline, 4-digit OTP box, active-trip actions, Complete, loading and empty states are all still present; file untouched. |
| 13 | Secret scan | PASS (basic) | grep for private-key headers, `sk-ant`, AWS key pattern: none. No `.env` file. `.env.example` has placeholders only. Not a substitute for a dedicated scanner. |

## Code changes made (all minimal, API contracts unchanged)
1. **OTP oracle closed** (app/api/bookings/[id]/route.ts): ownership/state (`applyEvent`) is now checked BEFORE the pickup OTP is verified. Previously any approved Captain could send `startTrip` with guesses for someone else's booking and tell "wrong OTP" (422) from "correct OTP, not yours" (409), and those guesses were never counted. Side effect: a duplicate `startTrip` retry after success now returns 200 (idempotent no-op) instead of 422 "invalid OTP". No OTP is re-verified or re-consumed.
2. **Duplicate-booking race closed** (app/api/bookings/route.ts): the 120-second duplicate check now also runs inside the per-rider advisory-lock transaction, so two simultaneous identical requests cannot both insert. Same 409 message as before.
3. **Penalty settle/waive bug fixed** (app/api/admin/captains/[id]/penalty/route.ts): `_sum.amount ?? 0` produced a number and `.greaterThan` then threw a TypeError when the LAST outstanding penalty was settled or waived (rolling the transaction back, so a locked Captain could not be unlocked). Now uses `new Prisma.Decimal(0)`.
4. **Active-assignment DB guard**: new migration `202611280000_active_captain_assignment_unique` (partial unique index + fail-safe preflight). Accept now maps a unique violation (P2002) to the existing 409 "BUSY" response instead of a 500.
5. **Single status projection** (lib/dutyFlow.ts): `legacyStatusOf` and `ACTIVE_ASSIGNMENT_STATES` are exported; the route imports them (the route's private copy was removed) so tests and the migration rule share one definition.
6. package.json: added scripts `test:server`, `test:db` only.

## Remaining blockers and owner decisions
See BACKEND_LIFECYCLE_AUDIT.md, DATABASE_TRANSACTION_AUDIT.md, SECURITY_AUDIT.md (section "Cloud audit addendum"), MIGRATION_SAFETY.md. Summary:
- Run, in an environment with network + PostgreSQL: install (commit the generated package-lock.json), `prisma validate/generate`, `npm run typecheck`, `npm run lint`, `prisma migrate deploy` on a disposable DB, `npm run test:unit`, `npm run test:server`, `npm run test:db` with `DCONNECT_TEST_DATABASE_URL`, `npm run build`, then the HTTP integration suite.
- Owner decisions: items O1–O9 in SECURITY_AUDIT.md (rate limiter, Captain disabled mid-duty, post-arrival Captain exit, 404 vs 409 for non-owners, KYC upload, workflow change approval).

## History
Pass 1 (2026-11-27 handoff snapshot, previous session): install BLOCKED, typecheck/Prisma/build NOT RUN, PostgreSQL BLOCKED, 80 unit tests passed with global tsx. Its log is kept at reports/unit-partial.log.
