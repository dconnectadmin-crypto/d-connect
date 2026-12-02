import { test } from "node:test";
import assert from "node:assert/strict";
import { RIDER_CANCELLATION_REASONS, CAPTAIN_CANCELLATION_REASONS, isRiderCancellationReason, isCaptainCancellationReason } from "../../lib/cancellation";

test("each side has exactly three distinct cancellation reasons", () => {
  assert.equal(RIDER_CANCELLATION_REASONS.length, 3);
  assert.equal(CAPTAIN_CANCELLATION_REASONS.length, 3);
  assert.equal(new Set(RIDER_CANCELLATION_REASONS).size, 3);
  assert.equal(new Set(CAPTAIN_CANCELLATION_REASONS).size, 3);
});
test("rider and captain cancellation reasons cannot be mixed", () => {
  assert.equal(isRiderCancellationReason("PLAN_CHANGED_OR_DELAY"), true);
  assert.equal(isCaptainCancellationReason("HEALTH_OR_MEDICAL_ISSUE"), true);
  assert.equal(isRiderCancellationReason("HEALTH_OR_MEDICAL_ISSUE"), false);
  assert.equal(isCaptainCancellationReason("BOOKED_BY_MISTAKE_OR_WRONG_LOCATION"), false);
});
