# Test Results — 2026-11-28

Environment: Node v22.23.5, npm 10.9.9, global tsx 4.23.12, global TypeScript 6.0.3. No dependencies installed (registry unreachable), no PostgreSQL.

| Suite | Command | Status | Result |
|---|---|---|---|
| Unit (all) | `tsx --test tests/unit/*.test.ts` | PASS | 95 tests, 95 pass, 0 fail, 0 skipped (log: reports/unit-full-2026-11-28.log) |
| — existing | (same run) | PASS | 80 tests, unchanged files |
| — new `lifecycleMatrix.test.ts` | (same run) | PASS | 10 tests, 3,264 state/event/actor/owner/trip combinations |
| — new `migrationSafety.test.ts` | (same run) | PASS | 5 tests (static SQL/migration history checks) |
| OTP logic (new) | `tsx --conditions=react-server --test tests/server/otp.test.ts` | PASS (caveat) | 7/7. Needed a throw-away stub for the uninstalled `server-only` package (deleted afterwards; real install provides it). Log: reports/otp-server-stubbed-2026-11-28.log |
| Targeted strict typecheck | `tsc -p <temp config>` TS 6.0.3 | PASS (partial) | 5 pure files only; NOT the project typecheck |
| Full typecheck / lint | `npm run typecheck`, `npm run lint` | BLOCKED | dependencies missing |
| HTTP integration (existing) | `tsx --test tests/integration/api.int.test.ts` | BLOCKED | 11 tests skipped (no app/DB/keys). Skipped is not passed. |
| DB constraint/concurrency/rollback (new) | `npm run test:db` | BLOCKED | 10 tests authored, 10 skipped, never executed |
| Production build | `npm run build` | BLOCKED | |
| Captain UI browser regression | — | NOT RUN | static review only |

## Test-quality checks
- Mutation check 1: removing the ownership check in `applyEvent` -> `lifecycleMatrix` ownership test FAILS (as intended).
- Mutation check 2: removing the explicit TERMINAL guard -> no test fails, because the `from` lists already exclude terminal states. The guard is redundant defence-in-depth; the "never APPLIED from a terminal state" property still holds and is asserted.
- Source was restored after each mutation (final run above is on unmodified-by-mutation code).

## Not covered by any executed test
Route-level behaviour of the code changes (OTP reorder, in-transaction duplicate check, P2002 -> 409, penalty Decimal fix), the new migration SQL on PostgreSQL, concurrency, rollback, Prisma generation, build and UI. These rely on code review until the DB/HTTP suites run.
No test was deleted or weakened. Recommended extra HTTP test once an app is available: a second, non-assigned Captain sending `startTrip` with a wrong OTP must get 409 (not 422) and must not change attempt counters.

## 2026-12-01 follow-up patch — verification status
- Source change: explicit Captain availability endpoint plus conditional transactional GPS update to prevent late GPS pings from restoring Online after Go Offline.
- Added integration coverage: GPS update before Go Online returns 409; Go Online then GPS update succeeds; Go Offline then late GPS update returns 409.
- Integration execution: NOT RUN in this environment (no `node_modules`, no PostgreSQL, no running application, and no environment secrets).
- Full TypeScript check, lint, Prisma validation, production build, and Android build: NOT RUN. Do not interpret this patch ZIP as production-verified.


## 2026-12-01 Captain release API/UI patch
- Static source review: PASS — `release` is included in request validation, maps to the existing lifecycle event, is restricted to CAPTAIN, and is checked by the lifecycle ownership/state rules.
- Static source review: PASS — Captain UI exposes reassignment request only in ACCEPTED and ARRIVING.
- Static source review: PASS — release clears assignment, returns flowState to DISPATCHING, resets dispatch radius/deadline, withdraws old offers and writes the audit event.
- Automated route/database integration: NOT RUN — dependencies and PostgreSQL are not available in this environment.
- Production build / full TypeScript check: NOT RUN — dependencies are not installed.
