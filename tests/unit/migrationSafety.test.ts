// Static (no database) checks of migration history and the active-assignment unique-index migration.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ACTIVE_ASSIGNMENT_STATES, legacyStatusOf } from "../../lib/dutyFlow";

const root = join(process.cwd(), "prisma", "migrations");
const dirs = readdirSync(root, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort();
const sql = (dir: string) => readFileSync(join(root, dir, "migration.sql"), "utf8");
const NEW = "202611280000_active_captain_assignment_unique";

test("migration history is ordered, uniquely named and PostgreSQL-locked; the three original migrations are still present", () => {
  assert.deepEqual(dirs.slice(0, 3), ["202611270000_initial", "202611270001_v5_core", "202611270002_lifecycle_timeout_audit"]);
  assert.ok(dirs.includes(NEW));
  assert.equal(new Set(dirs).size, dirs.length);
  for (const d of dirs) assert.match(d, /^\d{12}_[a-z0-9_]+$/);
  assert.match(readFileSync(join(root, "migration_lock.toml"), "utf8"), /provider\s*=\s*"postgresql"/);
});

test("active-assignment migration: partial unique index on the real table/column/enum names, active statuses only", () => {
  const text = sql(NEW);
  const idx = /CREATE UNIQUE INDEX "Booking_one_active_assignment_per_captain_key"\s+ON "Booking" \("captainId"\)\s+WHERE "captainId" IS NOT NULL AND "status" = 'ACCEPTED';/.exec(text);
  assert.ok(idx, "index definition must match");
  // 'ACCEPTED' is the only Booking.status that every in-flight Captain state projects to.
  const projected = new Set(ACTIVE_ASSIGNMENT_STATES.map(legacyStatusOf));
  assert.deepEqual([...projected], ["ACCEPTED"]);
});

test("active-assignment migration: has a fail-safe preflight and performs no destructive statement", () => {
  const text = sql(NEW);
  const code = text.split("\n").filter((line) => !line.trim().startsWith("--")).join("\n");
  assert.match(code, /RAISE EXCEPTION 'Migration aborted/);
  assert.ok(code.indexOf("RAISE EXCEPTION") < code.indexOf("CREATE UNIQUE INDEX"), "preflight must run before the index is created");
  assert.match(code, /HAVING count\(\*\) > 1/);
  for (const forbidden of [/\bDELETE\b/i, /\bUPDATE\b/i, /\bTRUNCATE\b/i, /\bDROP\b/i, /\bALTER\s+TABLE\b/i]) assert.doesNotMatch(code, forbidden);
});

test("the unique-index migration does not use an enum value added in the same transaction (EXPIRED is added by 0002)", () => {
  assert.doesNotMatch(sql(NEW).split("\n").filter((l) => !l.trim().startsWith("--")).join("\n"), /'EXPIRED'/);
});

test("earlier migrations were not rewritten to include the new index (history is append-only)", () => {
  for (const d of dirs.filter((x) => x !== NEW)) assert.doesNotMatch(sql(d), /Booking_one_active_assignment_per_captain_key/);
});
