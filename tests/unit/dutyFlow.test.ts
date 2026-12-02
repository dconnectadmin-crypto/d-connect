import { test } from "node:test";
import assert from "node:assert/strict";
import { applyEvent, isOfferExpired, nextAfterOfferFailure, TERMINAL, type Ctx, type FlowEvent, type FlowState, type Actor } from "../../lib/dutyFlow";

const ctx = (o: Partial<Ctx> = {}): Ctx => ({ tripType: "ONE_WAY", riderId: "r1", captainId: "c1", offeredToId: "c1", actorId: "c1", ...o });
const run = (s: FlowState, e: FlowEvent, a: Actor, c: Partial<Ctx> = {}) => applyEvent(s, e, a, ctx(c));
const to = (s: FlowState, e: FlowEvent, a: Actor, c: Partial<Ctx> = {}) => { const r = run(s, e, a, c); return r.kind === "APPLIED" ? r.to : r.kind === "REJECTED" ? r.code : "NOOP"; };

test("one-way happy path", () => {
  const steps: [FlowState, FlowEvent, Actor, FlowState][] = [["REQUESTED", "startDispatch", "SYSTEM", "DISPATCHING"], ["DISPATCHING", "offer", "SYSTEM", "OFFERED"], ["OFFERED", "accept", "CAPTAIN", "ACCEPTED"],
    ["ACCEPTED", "startArriving", "CAPTAIN", "ARRIVING"], ["ARRIVING", "arrive", "CAPTAIN", "ARRIVED"], ["ARRIVED", "startTrip", "CAPTAIN", "IN_PROGRESS"], ["IN_PROGRESS", "complete", "CAPTAIN", "COMPLETED"]];
  for (const [s, e, a, want] of steps) assert.equal(to(s, e, a), want, `${s} ${e}`);
});
test("waiting is optional; trip can start from WAITING", () => { assert.equal(to("ARRIVED", "startWaiting", "CAPTAIN"), "WAITING"); assert.equal(to("WAITING", "startTrip", "CAPTAIN"), "IN_PROGRESS"); });
test("RETURNING only for round trips; round trips must go through RETURNING; one-way cannot", () => {
  assert.equal(to("IN_PROGRESS", "startReturn", "CAPTAIN", { tripType: "ONE_WAY" }), "TRIP_TYPE_NOT_APPLICABLE");
  assert.equal(to("IN_PROGRESS", "startReturn", "CAPTAIN", { tripType: "ROUND_TRIP" }), "RETURNING");
  assert.equal(to("RETURNING", "complete", "CAPTAIN", { tripType: "ROUND_TRIP" }), "COMPLETED");
  assert.equal(to("IN_PROGRESS", "complete", "CAPTAIN", { tripType: "ROUND_TRIP" }), "ILLEGAL_TRANSITION");
});
test("only the captain the offer went to may accept; another captain is rejected", () => {
  assert.equal(to("OFFERED", "accept", "CAPTAIN", { actorId: "c2" }), "NOT_OWNER");
  assert.equal(to("OFFERED", "accept", "RIDER", { actorId: "r1" }), "FORBIDDEN_ROLE");
});
test("idempotent retry: same captain re-sending accept/arrive/complete is NOOP; another captain is rejected, not NOOP", () => {
  assert.equal(to("ACCEPTED", "accept", "CAPTAIN"), "NOOP"); assert.equal(to("ARRIVED", "arrive", "CAPTAIN"), "NOOP"); assert.equal(to("COMPLETED", "complete", "CAPTAIN"), "NOOP");
  assert.equal(to("ACCEPTED", "accept", "CAPTAIN", { actorId: "c2" }), "NOT_OWNER");
});
test("no skipping steps and no actions on the wrong actor", () => {
  assert.equal(to("OFFERED", "arrive", "CAPTAIN"), "ILLEGAL_TRANSITION"); assert.equal(to("ACCEPTED", "startTrip", "CAPTAIN"), "ILLEGAL_TRANSITION");
  assert.equal(to("IN_PROGRESS", "complete", "RIDER", { actorId: "r1" }), "FORBIDDEN_ROLE"); assert.equal(to("IN_PROGRESS", "complete", "CAPTAIN", { actorId: "c9" }), "NOT_OWNER");
  assert.equal(to("REQUESTED", "offer", "CAPTAIN"), "FORBIDDEN_ROLE");
});
test("rider may cancel until the captain is ARRIVING; after arrival only admin; must be the booking's rider", () => {
  for (const s of ["REQUESTED", "DISPATCHING", "OFFERED", "ACCEPTED", "ARRIVING"] as FlowState[]) assert.equal(to(s, "cancel", "RIDER", { actorId: "r1" }), "CANCELLED", s);
  for (const s of ["ARRIVED", "WAITING", "IN_PROGRESS", "RETURNING"] as FlowState[]) { assert.equal(to(s, "cancel", "RIDER", { actorId: "r1" }), "ILLEGAL_TRANSITION", s); assert.equal(to(s, "cancel", "ADMIN", { actorId: "a1" }), "CANCELLED", s); }
  assert.equal(to("REQUESTED", "cancel", "RIDER", { actorId: "r2" }), "NOT_OWNER");
});
test("terminal states accept nothing", () => {
  for (const s of TERMINAL) for (const e of ["startDispatch", "offer", "accept", "arrive", "startTrip", "complete", "release", "reassign", "expire"] as FlowEvent[]) {
    const r = run(s, e, e === "release" || e === "accept" || e === "arrive" || e === "startTrip" || e === "complete" ? "CAPTAIN" : e === "reassign" ? "ADMIN" : "SYSTEM");
    assert.ok(r.kind !== "APPLIED", `${s} ${e}`);
  }
  assert.equal(to("CANCELLED", "cancel", "ADMIN"), "NOOP");
});
test("decline / offer expiry / release / admin reassign return to DISPATCHING and clear the captain", () => {
  const d = run("OFFERED", "decline", "CAPTAIN"); assert.deepEqual(d, { kind: "APPLIED", to: "DISPATCHING", clearsCaptain: true });
  assert.equal(to("OFFERED", "offerExpired", "SYSTEM"), "DISPATCHING"); assert.equal(to("ARRIVING", "release", "CAPTAIN"), "DISPATCHING");
  assert.equal(to("ARRIVED", "release", "CAPTAIN"), "ILLEGAL_TRANSITION"); assert.equal(to("WAITING", "reassign", "ADMIN"), "DISPATCHING");
});
test("no captain found: only SYSTEM can EXPIRE a not-yet-accepted request", () => {
  assert.equal(to("DISPATCHING", "expire", "SYSTEM"), "EXPIRED"); assert.equal(to("ACCEPTED", "expire", "SYSTEM"), "ILLEGAL_TRANSITION"); assert.equal(to("DISPATCHING", "expire", "ADMIN"), "FORBIDDEN_ROLE");
});
test("offer expiry and retry budget", () => {
  const exp = new Date("2026-10-22T10:00:30Z");
  assert.ok(!isOfferExpired(exp, new Date("2026-10-22T10:00:29Z"))); assert.ok(isOfferExpired(exp, exp));
  assert.equal(nextAfterOfferFailure(2, 3), "DISPATCHING"); assert.equal(nextAfterOfferFailure(3, 3), "EXPIRED");
});


test("rider may cancel after Captain acceptance but not after arrival", () => {
  assert.equal(to("ACCEPTED", "cancel", "RIDER", { actorId: "r1" }), "CANCELLED");
  assert.equal(to("ARRIVING", "cancel", "RIDER", { actorId: "r1" }), "CANCELLED");
  assert.equal(to("ARRIVED", "cancel", "RIDER", { actorId: "r1" }), "ILLEGAL_TRANSITION");
});
test("Admin may complete or reassign an accepted duty", () => {
  assert.equal(to("ACCEPTED", "adminComplete", "ADMIN"), "COMPLETED");
  assert.equal(to("ARRIVED", "reassign", "ADMIN"), "DISPATCHING");
});
