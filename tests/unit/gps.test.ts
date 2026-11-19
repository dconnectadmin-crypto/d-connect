import { test } from "node:test";
import assert from "node:assert/strict";
import { classifyGps, mayReceiveOffer, haversineKm, rankByStraightLine, isValidLatLng, type GpsSample } from "../../lib/gps";

const now = new Date("2026-10-22T10:00:00Z");
const s = (o: Partial<GpsSample> & { agoMs?: number } = {}): GpsSample => ({ lat: 11.0168, lng: 76.9558, accuracyM: 15, recordedAt: new Date(now.getTime() - (o.agoMs ?? 5000)), ...o });

test("fresh and accurate = LIVE; 31 s old = STALE; over 5 min = OFFLINE", () => {
  assert.equal(classifyGps(s(), now).state, "LIVE"); assert.equal(classifyGps(s({ agoMs: 31_000 }), now).state, "STALE");
  assert.equal(classifyGps(s({ agoMs: 5 * 60_000 + 1 }), now).state, "OFFLINE"); assert.equal(classifyGps(s({ agoMs: 30_000 }), now).state, "LIVE");
});
test("poor accuracy is never LIVE", () => { const r = classifyGps(s({ accuracyM: 500 }), now); assert.deepEqual([r.state, r.reason], ["STALE", "POOR_ACCURACY"]); });
test("missing/invalid/future samples are UNKNOWN, never LIVE", () => {
  assert.equal(classifyGps(null, now).state, "UNKNOWN"); assert.equal(classifyGps(undefined, now).state, "UNKNOWN");
  for (const bad of [s({ lat: NaN }), s({ lng: 999 }), s({ lat: 0, lng: 0 }), s({ accuracyM: -1 }), s({ accuracyM: NaN }), s({ recordedAt: new Date("nope") })]) assert.equal(classifyGps(bad, now).state, "UNKNOWN");
  assert.equal(classifyGps(s({ agoMs: -120_000 }), now).reason, "FUTURE_TIMESTAMP");
});
test("only LIVE GPS may receive offers", () => { assert.ok(mayReceiveOffer(s(), now)); assert.ok(!mayReceiveOffer(s({ agoMs: 60_000 }), now)); assert.ok(!mayReceiveOffer(null, now)); });
test("isValidLatLng", () => { assert.ok(isValidLatLng(11, 77)); assert.ok(!isValidLatLng(91, 0)); assert.ok(!isValidLatLng(0, 0)); });
test("haversine: Coimbatore to Salem is roughly 145-152 km straight line; zero for same point", () => {
  const d = haversineKm({ lat: 11.0168, lng: 76.9558 }, { lat: 11.6643, lng: 78.146 }); assert.ok(d > 145 && d < 152, String(d));
  assert.equal(haversineKm({ lat: 11, lng: 77 }, { lat: 11, lng: 77 }), 0);
});
test("ranking drops non-LIVE and far captains, sorts by distance then id", () => {
  const pickup = { lat: 11.0168, lng: 76.9558 };
  const list = [
    { id: "far", gps: s({ lat: 11.6643, lng: 78.146 }) }, { id: "stale", gps: s({ agoMs: 120_000 }) }, { id: "none", gps: null },
    { id: "b", gps: s({ lat: 11.02, lng: 76.96 }) }, { id: "a", gps: s({ lat: 11.02, lng: 76.96 }) }, { id: "near", gps: s() },
  ];
  assert.deepEqual(rankByStraightLine(list, pickup, now).map(c => c.id), ["near", "a", "b"]);
});
