import { test } from "node:test";
import assert from "node:assert/strict";
import { bufferForDistance, intervalsConflict, validateScheduledAt, STANDARD_BUFFER_MS, LONG_TRIP_BUFFER_MS } from "../../lib/bookingPolicy";

const now = new Date("2026-11-27T12:00:00.000Z");
test("scheduled bookings are limited to seven days", () => {
  assert.equal(validateScheduledAt(new Date(now.getTime() + 7 * 24 * 60 * 60_000), now), true);
  assert.equal(validateScheduledAt(new Date(now.getTime() + 7 * 24 * 60 * 60_000 + 1), now), false);
  assert.equal(validateScheduledAt(new Date(now.getTime() - 1), now), false);
});
test("standard and long trips use two-hour and eight-hour buffers", () => {
  assert.equal(bufferForDistance(34.9), STANDARD_BUFFER_MS);
  assert.equal(bufferForDistance(35), LONG_TRIP_BUFFER_MS);
});
test("schedule overlap applies the larger trip buffer", () => {
  const first = { start: new Date(now.getTime()), end: new Date(now.getTime() + 60 * 60_000), distanceKm: 10 };
  const close = { start: new Date(now.getTime() + 2 * 60 * 60_000), end: new Date(now.getTime() + 3 * 60 * 60_000), distanceKm: 10 };
  const far = { start: new Date(now.getTime() + 4 * 60 * 60_000), end: new Date(now.getTime() + 5 * 60 * 60_000), distanceKm: 10 };
  assert.equal(intervalsConflict(first, close), true);
  assert.equal(intervalsConflict(first, far), false);
});
