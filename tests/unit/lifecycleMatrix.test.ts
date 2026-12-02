// Exhaustive, pure (no DB) checks of the 12-state lifecycle: 10 operational states + 2 terminal states (CANCELLED, EXPIRED).
// COMPLETED is the 10th operational state AND is terminal in code (no outgoing transitions), so TERMINAL has three members.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ACTIVE_ASSIGNMENT_STATES, TERMINAL, applyEvent, legacyStatusOf, type Actor, type Ctx, type FlowEvent, type FlowState } from "../../lib/dutyFlow";

const OPERATIONAL: FlowState[] = ["REQUESTED", "DISPATCHING", "OFFERED", "ACCEPTED", "ARRIVING", "ARRIVED", "WAITING", "IN_PROGRESS", "RETURNING", "COMPLETED"];
const TERMINAL_ONLY: FlowState[] = ["CANCELLED", "EXPIRED"];
const ALL_STATES: FlowState[] = [...OPERATIONAL, ...TERMINAL_ONLY];
const ALL_EVENTS: FlowEvent[] = ["startDispatch", "offer", "decline", "offerExpired", "accept", "startArriving", "arrive", "startWaiting", "startTrip", "startReturn", "complete", "adminComplete", "captainCancel", "release", "reassign", "cancel", "expire"];
const ACTORS: Actor[] = ["RIDER", "CAPTAIN", "ADMIN", "SYSTEM"];
const TRIPS = ["ONE_WAY", "ROUND_TRIP"] as const;

type Who = "owner" | "stranger";
const ctxFor = (actor: Actor, who: Who, tripType: "ONE_WAY" | "ROUND_TRIP"): Ctx => {
  const actorId = actor === "RIDER" ? (who === "owner" ? "rider1" : "rider2") : actor === "CAPTAIN" ? (who === "owner" ? "cap1" : "cap2") : actor === "ADMIN" ? "admin1" : null;
  return { tripType, riderId: "rider1", captainId: "cap1", offeredToId: "cap1", actorId };
};
function everyCombination(visit: (state: FlowState, event: FlowEvent, actor: Actor, who: Who, trip: "ONE_WAY" | "ROUND_TRIP", out: ReturnType<typeof applyEvent>) => void) {
  for (const state of ALL_STATES) for (const event of ALL_EVENTS) for (const actor of ACTORS) for (const who of ["owner", "stranger"] as const) for (const trip of TRIPS) {
    visit(state, event, actor, who, trip, applyEvent(state, event, actor, ctxFor(actor, who, trip)));
  }
}

test("source defines exactly the 12 authoritative flow states, matching the Prisma enum", () => {
  const schema = readFileSync(join(process.cwd(), "prisma", "schema.prisma"), "utf8");
  const body = /enum BookingFlowState \{([^}]*)\}/.exec(schema)?.[1] ?? "";
  const fromSchema = body.split(/\s+/).filter(Boolean);
  assert.deepEqual(fromSchema, ALL_STATES);
  assert.equal(ALL_STATES.length, 12);
  assert.equal(OPERATIONAL.length, 10);
});

test("terminal states: nothing is ever APPLIED out of COMPLETED, CANCELLED or EXPIRED (for any event, actor, owner, trip type)", () => {
  assert.deepEqual([...TERMINAL].sort(), ["CANCELLED", "COMPLETED", "EXPIRED"]);
  everyCombination((state, event, actor, who, trip, out) => {
    if (TERMINAL.includes(state)) assert.notEqual(out.kind, "APPLIED", `${state} --${event}--> by ${actor}/${who}/${trip} must not apply`);
  });
});

test("role boundaries: each actor can only ever APPLY its own events", () => {
  const allowed: Record<Actor, FlowEvent[]> = {
    RIDER: ["cancel"],
    CAPTAIN: ["decline", "accept", "startArriving", "arrive", "startWaiting", "startTrip", "startReturn", "complete", "captainCancel", "release"],
    ADMIN: ["adminComplete", "reassign", "cancel"],
    SYSTEM: ["startDispatch", "offer", "offerExpired", "expire"],
  };
  everyCombination((state, event, actor, who, trip, out) => {
    if (out.kind === "APPLIED") assert.ok(allowed[actor].includes(event), `${actor} must not APPLY ${event} (state ${state})`);
    if (!allowed[actor].includes(event)) assert.deepEqual(out, { kind: "REJECTED", code: "FORBIDDEN_ROLE" }, `${actor} ${event} ${state}`);
  });
});

test("ownership: a Rider or Captain who does not own the booking/offer can never APPLY an owner-restricted event", () => {
  everyCombination((state, event, actor, who, trip, out) => {
    if (who === "stranger" && (actor === "RIDER" || actor === "CAPTAIN")) assert.notEqual(out.kind, "APPLIED", `${actor} stranger ${event} ${state}`);
  });
});

test("every APPLIED transition lands on a valid state and never revives a terminal state", () => {
  everyCombination((state, event, actor, who, trip, out) => {
    if (out.kind !== "APPLIED") return;
    assert.ok(ALL_STATES.includes(out.to));
    assert.ok(!TERMINAL.includes(state));
    if (out.clearsCaptain) assert.equal(out.to, "DISPATCHING", `${event} clears the Captain only when going back to dispatch`);
  });
});

test("Rider cancellation is limited to pre-pickup-completion states; later states are Admin-only", () => {
  const riderOk: FlowState[] = ["REQUESTED", "DISPATCHING", "OFFERED", "ACCEPTED", "ARRIVING"];
  for (const state of ALL_STATES) {
    const out = applyEvent(state, "cancel", "RIDER", ctxFor("RIDER", "owner", "ONE_WAY"));
    if (riderOk.includes(state)) assert.equal(out.kind, "APPLIED", state);
    else assert.notEqual(out.kind, "APPLIED", state);
  }
  for (const state of ["ARRIVED", "WAITING", "IN_PROGRESS", "RETURNING"] as FlowState[]) assert.equal(applyEvent(state, "cancel", "ADMIN", ctxFor("ADMIN", "owner", "ONE_WAY")).kind, "APPLIED", `admin may cancel ${state}`);
});

test("trip-type rules: one-way trips never enter RETURNING; round trips cannot complete before RETURNING", () => {
  assert.deepEqual(applyEvent("IN_PROGRESS", "startReturn", "CAPTAIN", ctxFor("CAPTAIN", "owner", "ONE_WAY")), { kind: "REJECTED", code: "TRIP_TYPE_NOT_APPLICABLE" });
  assert.deepEqual(applyEvent("IN_PROGRESS", "complete", "CAPTAIN", ctxFor("CAPTAIN", "owner", "ROUND_TRIP")), { kind: "REJECTED", code: "ILLEGAL_TRANSITION" });
  assert.deepEqual(applyEvent("RETURNING", "complete", "CAPTAIN", ctxFor("CAPTAIN", "owner", "ONE_WAY")), { kind: "REJECTED", code: "ILLEGAL_TRANSITION" });
});

test("trip start requires ARRIVED or WAITING (the state in which the route verifies the pickup OTP)", () => {
  for (const state of ALL_STATES) {
    const out = applyEvent(state, "startTrip", "CAPTAIN", ctxFor("CAPTAIN", "owner", "ONE_WAY"));
    if (state === "ARRIVED" || state === "WAITING") assert.equal(out.kind, "APPLIED", state);
    else if (state === "IN_PROGRESS") assert.equal(out.kind, "NOOP", "duplicate trip start is an idempotent no-op that never re-verifies or re-consumes an OTP");
    else assert.equal(out.kind, "REJECTED", state);
  }
});

test("Booking.status projection: legacyStatusOf is total and consistent with the active-assignment set", () => {
  const expected: Record<FlowState, string> = {
    REQUESTED: "REQUESTED", DISPATCHING: "REQUESTED", OFFERED: "REQUESTED",
    ACCEPTED: "ACCEPTED", ARRIVING: "ACCEPTED", ARRIVED: "ACCEPTED", WAITING: "ACCEPTED", IN_PROGRESS: "ACCEPTED", RETURNING: "ACCEPTED",
    COMPLETED: "COMPLETED", CANCELLED: "CANCELLED", EXPIRED: "EXPIRED",
  };
  for (const state of ALL_STATES) assert.equal(legacyStatusOf(state), expected[state], state);
  assert.deepEqual([...ACTIVE_ASSIGNMENT_STATES].sort(), ALL_STATES.filter((s) => legacyStatusOf(s) === "ACCEPTED").sort());
});

test("every APPLIED transition keeps the status projection monotonic: a Captain is attached exactly while status is ACCEPTED", () => {
  everyCombination((state, event, actor, who, trip, out) => {
    if (out.kind !== "APPLIED") return;
    // Events that release the Captain must project back to REQUESTED so the partial unique index frees the slot in the same UPDATE.
    if (out.clearsCaptain) assert.equal(legacyStatusOf(out.to), "REQUESTED");
    // Events that end the duty must leave ACCEPTED so the slot is freed.
    if (out.to === "COMPLETED" || out.to === "CANCELLED" || out.to === "EXPIRED") assert.notEqual(legacyStatusOf(out.to), "ACCEPTED");
  });
});
