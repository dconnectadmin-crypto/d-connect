import { test } from "node:test";
import assert from "node:assert/strict";
import { newAlertState, detectNewOffers, shouldContinueRing, MAX_RINGS } from "../../lib/dutyAlert";
import { readSoundPref, writeSoundPref, SOUND_KEY } from "../../lib/soundPref";

const on = { online: true, hasActiveDuty: false };
test("first poll only records the baseline: opening the app or refreshing never rings", () => {
  const s = newAlertState();
  assert.deepEqual(detectNewOffers(s, ["a", "b"], on), []);
  assert.deepEqual(detectNewOffers(s, ["a", "b"], on), []);          // refresh: still nothing
});
test("a new open duty rings exactly once", () => {
  const s = newAlertState(); detectNewOffers(s, ["a"], on);
  assert.deepEqual(detectNewOffers(s, ["a", "c"], on), ["c"]);
  assert.deepEqual(detectNewOffers(s, ["a", "c"], on), []);          // same offer again: no duplicate ring
});
test("offline captain or captain on an active duty is not alerted, and the offer is not alerted later either", () => {
  const s = newAlertState(); detectNewOffers(s, [], on);
  assert.deepEqual(detectNewOffers(s, ["x"], { online: false, hasActiveDuty: false }), []);
  assert.deepEqual(detectNewOffers(s, ["x", "y"], { online: true, hasActiveDuty: true }), []);
  assert.deepEqual(detectNewOffers(s, ["x", "y"], on), []);
});
test("ids that are no longer open are forgotten (memory stays bounded)", () => {
  const s = newAlertState(); detectNewOffers(s, ["a", "b"], on); detectNewOffers(s, ["b"], on);
  assert.deepEqual([...s.seen], ["b"]);
});
test("ringing stops when the offer is gone, the captain goes offline/busy, or the limit is reached", () => {
  assert.equal(shouldContinueRing(1, ["a"], ["a"], on), true);
  assert.equal(shouldContinueRing(1, ["a"], ["b"], on), false);                       // accepted / cancelled / expired
  assert.equal(shouldContinueRing(1, ["a"], ["a"], { online: false, hasActiveDuty: false }), false);
  assert.equal(shouldContinueRing(1, ["a"], ["a"], { online: true, hasActiveDuty: true }), false);
  assert.equal(shouldContinueRing(MAX_RINGS, ["a"], ["a"], on), false);                // never endless
  assert.ok(MAX_RINGS <= 3);
});
test("sound preference: default ON, persists OFF/ON, survives blocked storage", () => {
  const m = new Map<string, string>(); const store = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
  assert.equal(readSoundPref(store), true);
  writeSoundPref(false, store); assert.equal(m.get(SOUND_KEY), "off"); assert.equal(readSoundPref(store), false);
  writeSoundPref(true, store); assert.equal(readSoundPref(store), true);
  const broken = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } };
  assert.equal(readSoundPref(broken), true); assert.doesNotThrow(() => writeSoundPref(false, broken)); assert.equal(readSoundPref(null), true);
});
