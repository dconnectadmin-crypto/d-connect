import { test } from "node:test";
import assert from "node:assert/strict";
import { DISPATCH_RADII_KM, rankDispatchCandidates, progressiveDispatchTiers, type DispatchCandidate } from "../../lib/dispatch";

const now = new Date("2026-11-27T12:00:00.000Z");
const base = (id: string, lat: number, lng: number): DispatchCandidate => ({
  id, active: true, approved: true, online: true, penaltyLocked: false, serviceAreas: ["Pudukkottai"],
  gps: { lat, lng, accuracyM: 20, recordedAt: new Date(now.getTime() - 60_000) },
  declined: false, locked: false, hasActiveDuty: false,
});

test("dispatch tiers expand only 10, 20 and 35 km", () => assert.deepEqual(DISPATCH_RADII_KM, [10, 20, 35]));
test("rank is nearest-first and excludes unapproved, stale, inaccurate, locked and wrong-area captains", () => {
  const pickup = { lat: 10, lng: 78, area: "Pudukkottai" };
  const candidates = [base("near", 10.01, 78), base("far", 10.2, 78), { ...base("pending", 10.001, 78), approved: false }, { ...base("old", 10.001, 78), gps: { ...base("old", 10.001, 78).gps!, recordedAt: new Date(now.getTime() - 4 * 60_000) } }, { ...base("poor", 10.001, 78), gps: { ...base("poor", 10.001, 78).gps!, accuracyM: 101 } }, { ...base("declined", 10.001, 78), declined: true }, { ...base("locked", 10.001, 78), locked: true }, { ...base("busy", 10.001, 78), hasActiveDuty: true }, { ...base("wrong-area", 10.001, 78), serviceAreas: ["Chennai"] }];
  assert.deepEqual(rankDispatchCandidates(candidates, pickup, now).map((candidate) => candidate.id), ["near", "far"]);
});
test("progressive rings do not repeat candidates", () => {
  const ranked = rankDispatchCandidates([base("a", 10.01, 78), base("b", 10.1, 78), base("c", 10.2, 78)], { lat: 10, lng: 78, area: "Pudukkottai" }, now);
  const tiers = progressiveDispatchTiers(ranked);
  assert.equal(tiers.flat().length, 3);
  assert.equal(new Set(tiers.flat().map((candidate) => candidate.id)).size, 3);
});
