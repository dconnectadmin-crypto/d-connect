// OTP logic tests. lib/otp.ts imports "server-only", which throws outside a React server context, so run these with:
//   npm run test:server        (tsx --conditions=react-server --test tests/server/*.test.ts)
import { test } from "node:test";
import assert from "node:assert/strict";

process.env.OTP_HMAC_SECRET = "test-hmac-secret-0123456789-abcdefghijklmnop";
process.env.OTP_ENCRYPTION_SECRET = "test-enc-secret-0123456789-abcdefghijklmnop";

import { createPickupOtp, decryptOtpForDelivery, encryptOtpForDelivery, verifyPickupOtp, type OtpAttemptState } from "../../lib/otp";

const NOW = new Date("2026-11-28T10:00:00.000Z");
const stateFor = (hash: string | null, expiresAt: Date | null, attempts = 0, lockedUntil: Date | null = null): OtpAttemptState => ({ hash, expiresAt, attempts, lockedUntil });
const wrongCode = (code: string) => (code === "0000" ? "0001" : "0000");

test("OTP is exactly 4 digits, expires in 10 minutes, and the stored hash is not the code", () => {
  for (let i = 0; i < 200; i += 1) {
    const otp = createPickupOtp("b1", NOW);
    assert.match(otp.code, /^\d{4}$/);
    assert.equal(otp.expiresAt.getTime() - NOW.getTime(), 10 * 60_000);
    assert.match(otp.hash, /^[0-9a-f]{64}$/);
  }
});

test("correct code verifies and resets attempts; a code is bound to its booking id", () => {
  const otp = createPickupOtp("b1", NOW);
  assert.deepEqual(verifyPickupOtp("b1", otp.code, stateFor(otp.hash, otp.expiresAt, 3), NOW), { ok: true, attempts: 0, lockedUntil: null });
  const other = verifyPickupOtp("b2", otp.code, stateFor(otp.hash, otp.expiresAt), NOW);
  assert.equal(other.ok, false);
});

test("failed attempts accumulate and the 5th failure locks for 15 minutes", () => {
  const otp = createPickupOtp("b1", NOW);
  const bad = wrongCode(otp.code);
  let state = stateFor(otp.hash, otp.expiresAt);
  for (let n = 1; n <= 4; n += 1) {
    const r = verifyPickupOtp("b1", bad, state, NOW);
    assert.equal(r.ok, false);
    if (!r.ok) { assert.equal(r.reason, "MISMATCH"); assert.equal(r.attempts, n); assert.equal(r.lockedUntil, null); state = stateFor(otp.hash, otp.expiresAt, r.attempts, r.lockedUntil); }
  }
  const fifth = verifyPickupOtp("b1", bad, state, NOW);
  assert.equal(fifth.ok, false);
  if (!fifth.ok) { assert.equal(fifth.reason, "LOCKED"); assert.equal(fifth.attempts, 5); assert.equal(fifth.lockedUntil?.getTime(), NOW.getTime() + 15 * 60_000); }
});

test("while locked even the CORRECT code is rejected; after the lock expires the correct code works", () => {
  const otp = createPickupOtp("b1", NOW);
  const locked = new Date(NOW.getTime() + 15 * 60_000);
  const during = verifyPickupOtp("b1", otp.code, stateFor(otp.hash, otp.expiresAt, 5, locked), NOW);
  assert.equal(during.ok, false);
  if (!during.ok) assert.equal(during.reason, "LOCKED");
  const later = new Date(locked.getTime() + 1);
  const longLived = new Date(later.getTime() + 60_000);
  assert.equal(verifyPickupOtp("b1", otp.code, stateFor(otp.hash, longLived, 5, locked), later).ok, true);
});

test("expired, missing or malformed OTPs are rejected without counting an attempt", () => {
  const otp = createPickupOtp("b1", NOW);
  const expired = verifyPickupOtp("b1", otp.code, stateFor(otp.hash, new Date(NOW.getTime() - 1), 2), NOW);
  assert.equal(expired.ok, false); if (!expired.ok) { assert.equal(expired.reason, "EXPIRED"); assert.equal(expired.attempts, 2); }
  const exactlyAtExpiry = verifyPickupOtp("b1", otp.code, stateFor(otp.hash, NOW, 0), NOW);
  assert.equal(exactlyAtExpiry.ok, false);
  for (const code of ["", "123", "12345", "abcd", "12 4"]) assert.equal(verifyPickupOtp("b1", code, stateFor(otp.hash, otp.expiresAt), NOW).ok, false, code);
  assert.equal(verifyPickupOtp("b1", otp.code, stateFor(null, null), NOW).ok, false, "after trip start the hash is cleared: replay is rejected");
});

test("delivery ciphertext round-trips, is randomized, never contains the plain code pattern, and rejects tampering", () => {
  const a = encryptOtpForDelivery("4821"); const b = encryptOtpForDelivery("4821");
  assert.notEqual(a, b);
  assert.equal(decryptOtpForDelivery(a), "4821");
  assert.ok(!a.includes("4821"));
  const [iv, tag, data] = a.split(".");
  assert.throws(() => decryptOtpForDelivery([iv, tag, `${data}A`].join(".")));
  assert.throws(() => decryptOtpForDelivery("not-a-ciphertext"));
});

test("both OTP secrets are mandatory and at least 32 characters (fail closed)", () => {
  const saved = process.env.OTP_HMAC_SECRET;
  try {
    process.env.OTP_HMAC_SECRET = "short";
    assert.throws(() => createPickupOtp("b1", NOW), /OTP_HMAC_SECRET/);
    delete process.env.OTP_HMAC_SECRET;
    assert.throws(() => createPickupOtp("b1", NOW), /OTP_HMAC_SECRET/);
  } finally { process.env.OTP_HMAC_SECRET = saved; }
});
