import { test } from "node:test";
import assert from "node:assert/strict";
import { ineligibleReasons, isEligible, eligibleDrivers, canChangeApproval, normalizeArea, type DriverCandidate, type DutyRequest } from "../../lib/matching";

const ok: DriverCandidate = { id: "d1", active: true, approval: "APPROVED", availability: "AVAILABLE", vehicleCategory: "CAR", serviceAreas: ["Coimbatore"], activeDutyCount: 0 };
const duty: DutyRequest = { id: "u1", vehicleCategory: "CAR", pickupArea: " coimbatore " };

test("approved, available, CAR driver in the pickup area is eligible (area match ignores case/spaces)", () => assert.ok(isEligible(ok, duty)));
test("each rule blocks independently", () => {
  assert.deepEqual(ineligibleReasons({ ...ok, active: false }, duty), ["ACCOUNT_DISABLED"]);
  assert.deepEqual(ineligibleReasons({ ...ok, approval: "PENDING" }, duty), ["NOT_APPROVED"]);
  assert.deepEqual(ineligibleReasons({ ...ok, approval: "REJECTED" }, duty), ["NOT_APPROVED"]);
  assert.deepEqual(ineligibleReasons({ ...ok, availability: "OFFLINE" }, duty), ["NOT_AVAILABLE"]);
  assert.deepEqual(ineligibleReasons({ ...ok, availability: "BUSY" }, duty), ["NOT_AVAILABLE"]);
  assert.deepEqual(ineligibleReasons({ ...ok, vehicleCategory: "LCV" }, duty), ["NOT_CAR"]);
  assert.deepEqual(ineligibleReasons(ok, { ...duty, vehicleCategory: "HTV" }), ["DUTY_NOT_CAR"]);
  assert.deepEqual(ineligibleReasons({ ...ok, serviceAreas: ["Salem"] }, duty), ["AREA_MISMATCH"]);
  assert.deepEqual(ineligibleReasons({ ...ok, activeDutyCount: 1 }, duty), ["HAS_ACTIVE_DUTY"]);
});
test("empty pickup area or no service areas never matches", () => {
  assert.deepEqual(ineligibleReasons(ok, { ...duty, pickupArea: "  " }), ["AREA_MISMATCH"]);
  assert.deepEqual(ineligibleReasons({ ...ok, serviceAreas: [] }, duty), ["AREA_MISMATCH"]);
});
test("eligibleDrivers filters and returns a stable order", () => {
  const list = [{ ...ok, id: "d3" }, { ...ok, id: "d2", approval: "PENDING" as const }, { ...ok, id: "d1" }];
  assert.deepEqual(eligibleDrivers(list, duty).map(d => d.id), ["d1", "d3"]);
});
test("approval workflow: only valid admin transitions", () => {
  assert.ok(canChangeApproval("PENDING", "APPROVED")); assert.ok(canChangeApproval("PENDING", "REJECTED"));
  assert.ok(canChangeApproval("APPROVED", "REJECTED")); assert.ok(!canChangeApproval("APPROVED", "PENDING"));
  assert.ok(!canChangeApproval("PENDING", "PENDING")); assert.ok(!canChangeApproval("REJECTED", "APPROVED"));
});
test("normalizeArea collapses whitespace and case", () => assert.equal(normalizeArea("  Tiruppur   North "), "tiruppur north"));
