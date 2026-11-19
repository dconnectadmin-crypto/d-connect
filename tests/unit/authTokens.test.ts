import { test } from "node:test";
import assert from "node:assert/strict";
import { issueToken, hashToken, newTokenValue, checkTokenRow, isSessionCurrent, checkPassword, TTL_MS } from "../../lib/authTokens";

const now = new Date("2026-10-22T10:00:00Z");
test("tokens are long, unique and URL-safe; only the SHA-256 hash is derivable for storage", async () => {
  const a = newTokenValue(), b = newTokenValue(); assert.notEqual(a, b); assert.match(a, /^[A-Za-z0-9_-]{43}$/);
  const h = await hashToken(a); assert.match(h, /^[0-9a-f]{64}$/); assert.equal(h, await hashToken(a)); assert.notEqual(h, a);
  assert.equal(await hashToken("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");   // known SHA-256 test vector
});
test("issued tokens expire after the configured time", async () => {
  const r = await issueToken("PASSWORD_RESET", now); assert.equal(r.expiresAt.getTime() - now.getTime(), TTL_MS.PASSWORD_RESET); assert.equal(await hashToken(r.token), r.tokenHash);
  assert.ok(TTL_MS.PASSWORD_RESET < TTL_MS.EMAIL_VERIFY);
});
test("token row checks: valid, expired, used, wrong type and missing", () => {
  const ok = { type: "PASSWORD_RESET" as const, expiresAt: new Date(now.getTime() + 1000), usedAt: null };
  assert.deepEqual(checkTokenRow(ok, "PASSWORD_RESET", now), { ok: true });
  assert.deepEqual(checkTokenRow({ ...ok, expiresAt: now }, "PASSWORD_RESET", now), { ok: false, code: "EXPIRED" });
  assert.deepEqual(checkTokenRow({ ...ok, usedAt: now }, "PASSWORD_RESET", now), { ok: false, code: "USED" });
  assert.deepEqual(checkTokenRow(ok, "EMAIL_VERIFY", now), { ok: false, code: "INVALID" });
  assert.deepEqual(checkTokenRow(null, "PASSWORD_RESET", now), { ok: false, code: "INVALID" });
});
test("session version: must match exactly; missing/old/non-number are rejected", () => {
  assert.ok(isSessionCurrent(3, 3)); for (const v of [2, 4, undefined, null, "3", 3.5, NaN]) assert.ok(!isSessionCurrent(v, 3));
});
test("password rules count BYTES for bcrypt (Tamil text hits the 72-byte limit early)", () => {
  assert.deepEqual(checkPassword("abcdefgh"), { ok: true }); assert.deepEqual(checkPassword("abcdefg"), { ok: false, code: "TOO_SHORT" });
  assert.deepEqual(checkPassword("a".repeat(72)), { ok: true }); assert.deepEqual(checkPassword("a".repeat(73)), { ok: false, code: "TOO_LONG_BYTES" });
  const tamil25 = "க".repeat(25);   // 25 characters (passes a 72-character limit) but 75 bytes
  assert.equal([...tamil25].length, 25); assert.deepEqual(checkPassword(tamil25), { ok: false, code: "TOO_LONG_BYTES" }); assert.deepEqual(checkPassword("க".repeat(24)), { ok: true });
  assert.deepEqual(checkPassword(12345678), { ok: false, code: "NOT_TEXT" });
});
