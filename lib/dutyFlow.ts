// Canonical Rider/Captain duty lifecycle (pure rules, no DB). The server must call applyEvent() inside a DB
// transaction and write the new status + server timestamp + audit record in that SAME transaction.
// The persisted Booking.flowState column is the canonical lifecycle; Booking.status remains a compatibility projection.
export type FlowState = "REQUESTED" | "DISPATCHING" | "OFFERED" | "ACCEPTED" | "ARRIVING" | "ARRIVED" | "WAITING" | "IN_PROGRESS" | "RETURNING" | "COMPLETED" | "CANCELLED" | "EXPIRED";
export type FlowEvent = "startDispatch" | "offer" | "decline" | "offerExpired" | "accept" | "startArriving" | "arrive" | "startWaiting" | "startTrip" | "startReturn" | "complete" | "adminComplete" | "captainCancel" | "release" | "reassign" | "cancel" | "expire";
export type Actor = "RIDER" | "CAPTAIN" | "ADMIN" | "SYSTEM";
export type TripType = "ONE_WAY" | "ROUND_TRIP";           // RETURNING only exists for ROUND_TRIP
export const TERMINAL: FlowState[] = ["COMPLETED", "CANCELLED", "EXPIRED"];

type Rule = { to: FlowState; from: FlowState[]; actors: Actor[]; owner?: "RIDER" | "CAPTAIN" | "OFFERED_CAPTAIN" };
const LIVE: FlowState[] = ["REQUESTED", "DISPATCHING", "OFFERED", "ACCEPTED", "ARRIVING", "ARRIVED", "WAITING", "IN_PROGRESS", "RETURNING"];
const RULES: Record<FlowEvent, Rule> = {
  startDispatch: { to: "DISPATCHING", from: ["REQUESTED"], actors: ["SYSTEM"] },
  offer:         { to: "OFFERED", from: ["DISPATCHING"], actors: ["SYSTEM"] },
  decline:       { to: "DISPATCHING", from: ["OFFERED"], actors: ["CAPTAIN"], owner: "OFFERED_CAPTAIN" },      // next captain is tried
  offerExpired:  { to: "DISPATCHING", from: ["OFFERED"], actors: ["SYSTEM"] },
  accept:        { to: "ACCEPTED", from: ["OFFERED"], actors: ["CAPTAIN"], owner: "OFFERED_CAPTAIN" },
  startArriving: { to: "ARRIVING", from: ["ACCEPTED"], actors: ["CAPTAIN"], owner: "CAPTAIN" },
  arrive:        { to: "ARRIVED", from: ["ARRIVING"], actors: ["CAPTAIN"], owner: "CAPTAIN" },
  startWaiting:  { to: "WAITING", from: ["ARRIVED"], actors: ["CAPTAIN"], owner: "CAPTAIN" },
  startTrip:     { to: "IN_PROGRESS", from: ["ARRIVED", "WAITING"], actors: ["CAPTAIN"], owner: "CAPTAIN" },
  startReturn:   { to: "RETURNING", from: ["IN_PROGRESS"], actors: ["CAPTAIN"], owner: "CAPTAIN" },
  complete:      { to: "COMPLETED", from: ["IN_PROGRESS", "RETURNING"], actors: ["CAPTAIN"], owner: "CAPTAIN" },
  adminComplete: { to: "COMPLETED", from: ["ACCEPTED", "ARRIVING", "ARRIVED", "WAITING", "IN_PROGRESS", "RETURNING"], actors: ["ADMIN"] },
  captainCancel: { to: "CANCELLED", from: ["ACCEPTED"], actors: ["CAPTAIN"], owner: "CAPTAIN" },
  release:       { to: "DISPATCHING", from: ["ACCEPTED", "ARRIVING"], actors: ["CAPTAIN"], owner: "CAPTAIN" },    // reassignment: captain steps back
  reassign:      { to: "DISPATCHING", from: ["OFFERED", "ACCEPTED", "ARRIVING", "ARRIVED", "WAITING"], actors: ["ADMIN"] },
  cancel:        { to: "CANCELLED", from: LIVE, actors: ["RIDER", "ADMIN"], owner: "RIDER" },                      // rider limited below; admin any live state
  expire:        { to: "EXPIRED", from: ["REQUESTED", "DISPATCHING", "OFFERED"], actors: ["SYSTEM"] },             // no captain found in time
};
const RIDER_CANCEL_FROM: FlowState[] = ["REQUESTED", "DISPATCHING", "OFFERED", "ACCEPTED", "ARRIVING"];  // after arrival: admin only (cancellation fee rules not defined yet)

export type Ctx = { tripType: TripType; riderId: string; captainId: string | null; offeredToId: string | null; actorId: string | null };
export type Outcome =
  | { kind: "APPLIED"; to: FlowState; clearsCaptain: boolean }
  | { kind: "NOOP"; state: FlowState }                                   // idempotent retry: nothing to write
  | { kind: "REJECTED"; code: "TERMINAL" | "FORBIDDEN_ROLE" | "NOT_OWNER" | "ILLEGAL_TRANSITION" | "TRIP_TYPE_NOT_APPLICABLE" };

export function applyEvent(state: FlowState, event: FlowEvent, actor: Actor, ctx: Ctx): Outcome {
  const r = RULES[event];
  if (!r.actors.includes(actor)) return { kind: "REJECTED", code: "FORBIDDEN_ROLE" };
  const owns = (() => {
    if (actor === "ADMIN" || actor === "SYSTEM" || !r.owner) return true;
    if (r.owner === "RIDER") return ctx.actorId !== null && ctx.actorId === ctx.riderId;
    if (r.owner === "CAPTAIN") return ctx.actorId !== null && ctx.actorId === ctx.captainId;
    return ctx.actorId !== null && ctx.actorId === ctx.offeredToId;
  })();
  if (!owns) return { kind: "REJECTED", code: "NOT_OWNER" };
  if (event === "startReturn" && ctx.tripType !== "ROUND_TRIP") return { kind: "REJECTED", code: "TRIP_TYPE_NOT_APPLICABLE" };
  if (event === "complete" && ((ctx.tripType === "ROUND_TRIP" && state === "IN_PROGRESS") || (ctx.tripType === "ONE_WAY" && state === "RETURNING"))) return { kind: "REJECTED", code: "ILLEGAL_TRANSITION" };
  if (state === r.to && r.to !== "DISPATCHING" && owns) return { kind: "NOOP", state };   // retry of an event that already took effect
  if (TERMINAL.includes(state)) return { kind: "REJECTED", code: "TERMINAL" };
  const allowed = event === "cancel" && actor === "RIDER" ? RIDER_CANCEL_FROM : r.from;
  if (!allowed.includes(state)) return { kind: "REJECTED", code: "ILLEGAL_TRANSITION" };
  return { kind: "APPLIED", to: r.to, clearsCaptain: ["decline", "offerExpired", "release", "reassign"].includes(event) };
}

// ---- Booking.status compatibility projection (single source of truth; the live routes and tests both use it) ----
export type LegacyStatus = "REQUESTED" | "ACCEPTED" | "COMPLETED" | "CANCELLED" | "EXPIRED";
/** The six states in which a Captain holds an active assignment. Booking.status projects all of them to "ACCEPTED". */
export const ACTIVE_ASSIGNMENT_STATES: readonly FlowState[] = ["ACCEPTED", "ARRIVING", "ARRIVED", "WAITING", "IN_PROGRESS", "RETURNING"];
export function legacyStatusOf(state: FlowState): LegacyStatus {
  if (state === "COMPLETED" || state === "CANCELLED" || state === "EXPIRED") return state;
  if (ACTIVE_ASSIGNMENT_STATES.includes(state)) return "ACCEPTED";
  return "REQUESTED";   // REQUESTED, DISPATCHING, OFFERED
}

// ---- Offer expiry and retry budget ----
export const isOfferExpired = (offerExpiresAt: Date, now: Date) => now.getTime() >= offerExpiresAt.getTime();
/** After a failed offer: try the next captain, or give up (EXPIRED) once the attempt budget is used. */
export const nextAfterOfferFailure = (attemptsMade: number, maxAttempts: number): "DISPATCHING" | "EXPIRED" => (attemptsMade >= maxAttempts ? "EXPIRED" : "DISPATCHING");
