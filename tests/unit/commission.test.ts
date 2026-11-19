import { test } from "node:test";
import assert from "node:assert/strict";
import { splitFare, validateModel, grossFromParts, MAX_COMMISSION_BPS } from "../../lib/commission";

const split = (g: unknown, m: unknown) => { const r = splitFare(g, m); return r.ok ? r.value : r.code; };
test("5% cap is the maximum; 5% is accepted, above is rejected, in any form", () => {
  assert.equal(MAX_COMMISSION_BPS, 500); assert.ok(validateModel({ kind: "COMMISSION", rateBps: 500 }).ok);
  for (const r of [501, 1000, 10_000]) assert.deepEqual(validateModel({ kind: "COMMISSION", rateBps: r }), { ok: false, code: "COMMISSION_ABOVE_CAP" });
  for (const r of [-1, 2.5, NaN, "5", null, undefined]) assert.deepEqual(validateModel({ kind: "COMMISSION", rateBps: r }), { ok: false, code: "INVALID_MODEL" });
  for (const m of [null, undefined, {}, { kind: "OTHER" }, "COMMISSION"]) assert.deepEqual(validateModel(m), { ok: false, code: "INVALID_MODEL" });
});
test("commission split is exact and commission + net always equals gross", () => {
  assert.deepEqual(split(100000, { kind: "COMMISSION", rateBps: 500 }), { grossPaise: 100000, commissionPaise: 5000, captainNetPaise: 95000, rateBps: 500 });
  for (const g of [1, 7, 99, 101, 12345, 999_999, 10_000_000_00]) {
    const r = splitFare(g, { kind: "COMMISSION", rateBps: 500 }); assert.ok(r.ok); if (!r.ok) return;
    assert.equal(r.value.commissionPaise + r.value.captainNetPaise, g); assert.ok(r.value.commissionPaise * 100 <= g * 5, `cap broken for ${g}`);
  }
});
test("rounding goes in the captain's favour (floor)", () => { assert.equal((split(99, { kind: "COMMISSION", rateBps: 500 }) as any).commissionPaise, 4); assert.equal((split(19, { kind: "COMMISSION", rateBps: 500 }) as any).commissionPaise, 0); });
test("Free and Subscription take no per-trip commission", () => {
  assert.equal((split(50000, { kind: "FREE" }) as any).captainNetPaise, 50000); assert.equal((split(50000, { kind: "SUBSCRIPTION" }) as any).commissionPaise, 0);
});
test("invalid gross amounts are rejected (float, negative, NaN, Infinity, string, oversize)", () => {
  for (const g of [10.5, -1, NaN, Infinity, "1000", null, 10_000_000_01 * 100]) assert.equal(split(g, { kind: "FREE" }), "INVALID_AMOUNT");
  assert.equal(split(1000, { kind: "COMMISSION", rateBps: 900 }), "COMMISSION_ABOVE_CAP");
});
test("fare parts are summed as integer paise only", () => {
  assert.deepEqual(grossFromParts({ base: 5000, distance: 12000, waiting: 0 }), { ok: true, value: 17000 });
  for (const p of [{ base: 10.5 }, { base: -1 }, { base: "5" }, { a: 9_000_000_00, b: 9_000_000_00 }]) assert.deepEqual(grossFromParts(p as any), { ok: false, code: "INVALID_AMOUNT" });
});
