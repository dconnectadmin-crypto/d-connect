import { test } from "node:test";
import assert from "node:assert/strict";
import { authorizeAdmin, checkPhone, normalizeIndianPhone, canBootstrapAdmin } from "../../lib/authz";

test("no token / bad token -> 401; valid non-admin -> 403; ADMIN claim -> 200", () => {
  for (const d of [null, undefined, {}, { uid: "" }, { uid: 5 }]) assert.deepEqual(authorizeAdmin(d as any), { status: 401, code: "UNAUTHENTICATED" });
  for (const role of [undefined, "RIDER", "CAPTAIN", "admin", "ADMINISTRATOR", true]) assert.deepEqual(authorizeAdmin({ uid: "u1", role }), { status: 403, code: "FORBIDDEN" });
  assert.deepEqual(authorizeAdmin({ uid: "u1", role: "ADMIN" }), { status: 200 });
});
test("phone numbers normalise to +91 form; garbage is rejected", () => {
  for (const p of ["9876543210", "+91 98765 43210", "919876543210", "98765-43210"]) assert.equal(normalizeIndianPhone(p), "+919876543210");
  for (const p of ["12345", "5876543210", "+1 415 555 0100", "", "abcdefghij"]) assert.equal(normalizeIndianPhone(p), null);
});
test("trusted phone comes from the verified token: unverified / mismatch / invalid / match", () => {
  assert.deepEqual(checkPhone("9876543210", { uid: "u" }), { ok: false, code: "PHONE_UNVERIFIED" });
  assert.deepEqual(checkPhone("9876543210", null), { ok: false, code: "PHONE_UNVERIFIED" });
  assert.deepEqual(checkPhone("9123456789", { uid: "u", phone_number: "+919876543210" }), { ok: false, code: "PHONE_MISMATCH" });
  assert.deepEqual(checkPhone("123", { uid: "u", phone_number: "+919876543210" }), { ok: false, code: "PHONE_INVALID" });
  assert.deepEqual(checkPhone("98765 43210", { uid: "u", phone_number: "+919876543210" }), { ok: true, phone: "+919876543210" });
});
test("first-admin bootstrap: only with zero admins, a strong server secret, and the exact secret", () => {
  const secret = "a-long-random-server-secret-123456";
  const base = { existingAdminCount: 0, providedSecret: secret, expectedSecret: secret, callerUid: "u1" };
  assert.ok(canBootstrapAdmin(base));
  assert.ok(!canBootstrapAdmin({ ...base, existingAdminCount: 1 })); assert.ok(!canBootstrapAdmin({ ...base, providedSecret: secret + "x" }));
  assert.ok(!canBootstrapAdmin({ ...base, providedSecret: undefined })); assert.ok(!canBootstrapAdmin({ ...base, callerUid: "" }));
  assert.ok(!canBootstrapAdmin({ ...base, expectedSecret: undefined, providedSecret: undefined })); assert.ok(!canBootstrapAdmin({ ...base, expectedSecret: "short", providedSecret: "short" }));
});
