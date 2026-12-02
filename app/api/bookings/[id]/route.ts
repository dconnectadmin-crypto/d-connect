import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { authorize } from "@/lib/auth";
import { bookingAction } from "@/lib/validation";
import { applyEvent, legacyStatusOf, type FlowEvent, type FlowState } from "@/lib/dutyFlow";
import { isRiderCancellationReason, isCaptainCancellationReason } from "@/lib/cancellation";
import { verifyPickupOtp } from "@/lib/otp";
import { rateLimited } from "@/lib/ratelimit";

const FRESH_MS = 3 * 60_000;
const changed = "Booking changed. Please refresh.";
const normalizeArea = (value: string) => value.normalize("NFC").trim().replace(/\s+/g, " ").toLocaleLowerCase("en-IN");

const legacyStatus = legacyStatusOf;

function actorEvent(action: string, role: "RIDER" | "CAPTAIN" | "ADMIN"): FlowEvent | null {
  if (action === "cancel" && role === "CAPTAIN") return "captainCancel";
  if (action === "accept" || action === "decline" || action === "startArriving" || action === "arrive" || action === "startWaiting" || action === "startTrip" || action === "startReturn" || action === "complete" || action === "adminComplete" || action === "reassign" || action === "release" || action === "cancel") return action;
  return null;
}

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await authorize(["RIDER", "CAPTAIN", "ADMIN"]);
  if (!auth.user) return auth.error;
  const { id } = await params;
  if (rateLimited(`booking-action:${auth.user.id}`, 30, 60_000)) return NextResponse.json({ error: "Too many booking actions. Please wait." }, { status: 429 });

  const parsed = bookingAction.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  const { action, reason, otp } = parsed.data;
  const role = auth.user.role;
  if (action === "cancel" && role === "RIDER" && !isRiderCancellationReason(reason)) return NextResponse.json({ error: "Choose one of the rider cancellation reasons." }, { status: 400 });
  if (action === "cancel" && role === "CAPTAIN" && !isCaptainCancellationReason(reason)) return NextResponse.json({ error: "Choose one of the captain cancellation reasons." }, { status: 400 });
  if (action === "startTrip" && !otp) return NextResponse.json({ error: "Enter the four-digit pickup OTP to start the trip." }, { status: 400 });

  const event = actorEvent(action, role);
  if (!event) return NextResponse.json({ error: "Unsupported booking action." }, { status: 400 });

  if (action === "accept") {
    if (role !== "CAPTAIN") return NextResponse.json({ error: "Only a Captain can accept an offer." }, { status: 403 });
    const result = await db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`dispatch-booking:${id}`}))`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${auth.user.id}))`;
      const [profile, location, activeDuty, booking, offer] = await Promise.all([
        tx.captainProfile.findUnique({ where: { userId: auth.user.id }, include: { user: { select: { active: true } } } }),
        tx.captainLocation.findUnique({ where: { captainId: auth.user.id } }),
        tx.booking.count({ where: { captainId: auth.user.id, status: "ACCEPTED" } }),
        tx.booking.findUnique({ where: { id }, select: { id: true, status: true, flowState: true, riderId: true, captainId: true, type: true, pickupArea: true } }),
        tx.dispatchOffer.findFirst({ where: { bookingId: id, captainId: auth.user.id, status: "OFFERED", expiresAt: { gt: new Date() } } }),
      ]);
      if (!booking || booking.status !== "REQUESTED" || booking.flowState !== "OFFERED" || booking.captainId) return { code: "CHANGED" as const };
      if (!offer) return { code: "OFFER_EXPIRED" as const };
      if (!profile || !profile.user.active || profile.approvalStatus !== "APPROVED" || !profile.online) return { code: "NOT_APPROVED" as const };
      if (profile.penaltyLocked || profile.penaltyDue.greaterThan(0)) return { code: "PENALTY" as const };
      if (activeDuty > 0) return { code: "BUSY" as const };
      if (!location || Date.now() - location.updatedAt.getTime() < 0 || Date.now() - location.updatedAt.getTime() > FRESH_MS || location.accuracyM < 0 || location.accuracyM > 100) return { code: "GPS" as const };
      if (!booking.pickupArea || !profile.serviceAreas.some((area) => normalizeArea(area) === normalizeArea(booking.pickupArea!))) return { code: "AREA" as const };
      const transition = applyEvent(booking.flowState as FlowState, "accept", "CAPTAIN", { tripType: booking.type, riderId: booking.riderId, captainId: booking.captainId, offeredToId: offer.captainId, actorId: auth.user.id });
      if (transition.kind !== "APPLIED") return { code: "CHANGED" as const };
      const acceptedOffer = await tx.dispatchOffer.updateMany({ where: { id: offer.id, status: "OFFERED", expiresAt: { gt: new Date() } }, data: { status: "ACCEPTED", respondedAt: new Date() } });
      if (acceptedOffer.count !== 1) return { code: "OFFER_EXPIRED" as const };
      const accepted = await tx.booking.updateMany({ where: { id, status: "REQUESTED", flowState: "OFFERED", captainId: null }, data: { status: "ACCEPTED", flowState: "ACCEPTED", captainId: auth.user.id, acceptedAt: new Date() } });
      if (accepted.count !== 1) throw new Error("BOOKING_ACCEPT_RACE");
      await tx.dispatchOffer.updateMany({ where: { bookingId: id, captainId: { not: auth.user.id }, status: "OFFERED" }, data: { status: "WITHDRAWN", respondedAt: new Date() } });
      await tx.bookingAuditLog.create({ data: { bookingId: id, actorId: auth.user.id, actorRole: role, event: "accept", fromState: booking.flowState, toState: "ACCEPTED" } });
      return { code: "OK" as const };
    }).catch((error: unknown) => {
      if (error instanceof Error && error.message === "BOOKING_ACCEPT_RACE") return { code: "CHANGED" as const };
      // DB-level backstop (Booking_one_active_assignment_per_captain_key): a concurrent assignment slipped past the app checks.
      if ((error as { code?: string } | null)?.code === "P2002") return { code: "BUSY" as const };
      throw error;
    });
    if (result.code === "OK") return NextResponse.json({ ok: true, status: "ACCEPTED", flowState: "ACCEPTED" });
    const messages: Record<string, { status: number; error: string }> = {
      CHANGED: { status: 409, error: changed }, OFFER_EXPIRED: { status: 409, error: "This offer has expired or is no longer assigned to you." },
      NOT_APPROVED: { status: 403, error: "Only an active, approved Captain can accept bookings." }, PENALTY: { status: 423, error: "Settle your pending cancellation penalty before accepting bookings." },
      BUSY: { status: 409, error: "Finish your current duty first." }, GPS: { status: 409, error: "Share fresh GPS with accuracy within 100 metres before accepting." },
      AREA: { status: 403, error: "This pickup is outside your approved service area." },
    };
    const message = messages[result.code];
    return NextResponse.json({ error: message.error }, { status: message.status });
  }

  if (action === "decline") {
    if (role !== "CAPTAIN") return NextResponse.json({ error: "Only the offered Captain can decline." }, { status: 403 });
    const result = await db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`dispatch-booking:${id}`}))`;
      const booking = await tx.booking.findUnique({ where: { id }, select: { flowState: true, riderId: true, captainId: true, type: true } });
      const offer = await tx.dispatchOffer.findFirst({ where: { bookingId: id, captainId: auth.user.id, status: "OFFERED", expiresAt: { gt: new Date() } } });
      if (!booking || !offer) return false;
      const transition = applyEvent(booking.flowState as FlowState, "decline", "CAPTAIN", { tripType: booking.type, riderId: booking.riderId, captainId: booking.captainId, offeredToId: offer.captainId, actorId: auth.user.id });
      if (transition.kind !== "APPLIED") return false;
      const updated = await tx.dispatchOffer.updateMany({ where: { id: offer.id, status: "OFFERED", expiresAt: { gt: new Date() } }, data: { status: "DECLINED", respondedAt: new Date() } });
      if (updated.count !== 1) return false;
      await tx.booking.updateMany({ where: { id, flowState: "OFFERED", status: "REQUESTED" }, data: { flowState: "DISPATCHING" } });
      await tx.bookingAuditLog.create({ data: { bookingId: id, actorId: auth.user.id, actorRole: role, event: "decline", fromState: "OFFERED", toState: "DISPATCHING" } });
      return true;
    });
    return result ? NextResponse.json({ ok: true, flowState: "DISPATCHING" }) : NextResponse.json({ error: "This offer is no longer active." }, { status: 409 });
  }

  if (action === "complete" && role !== "CAPTAIN") return NextResponse.json({ error: "Use the Admin completion action." }, { status: 403 });
  if (action === "adminComplete" && role !== "ADMIN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (action === "reassign" && role !== "ADMIN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (action === "release" && role !== "CAPTAIN") return NextResponse.json({ error: "Only the assigned Captain can request reassignment." }, { status: 403 });
  if (["startArriving", "arrive", "startWaiting", "startTrip", "startReturn", "complete"].includes(action) && role !== "CAPTAIN") return NextResponse.json({ error: "Only the assigned Captain can perform this trip action." }, { status: 403 });

  if (action === "cancel" && role === "CAPTAIN") {
    const penalty = Number(process.env.CAPTAIN_CANCEL_PENALTY_AMOUNT);
    if (!Number.isFinite(penalty) || penalty <= 0) return NextResponse.json({ error: "Captain cancellation penalty amount is not configured; contact Admin." }, { status: 503 });
  }

  const result = await db.$transaction(async (tx): Promise<{ code: string; state?: FlowState }> => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`dispatch-booking:${id}`}))`;
    if (action === "cancel" && role === "CAPTAIN") await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${auth.user.id}))`;
    const booking = await tx.booking.findUnique({ where: { id }, select: {
      id: true, status: true, flowState: true, riderId: true, captainId: true, type: true, mode: true, scheduledAt: true,
      pickupOtpHash: true, pickupOtpExpiresAt: true, pickupOtpAttempts: true, pickupOtpLockedUntil: true,
    } });
    if (!booking) return { code: "NOT_FOUND" as const };
    const mappedEvent = event as FlowEvent;
    const actor = role;
    const transition = applyEvent(booking.flowState as FlowState, mappedEvent, actor, { tripType: booking.type, riderId: booking.riderId, captainId: booking.captainId, offeredToId: null, actorId: auth.user.id });
    if (transition.kind !== "APPLIED" && transition.kind !== "NOOP") return { code: transition.code as string };
    if (transition.kind === "NOOP") return { code: "OK" as const, state: transition.state };

    if (action === "startTrip") {
      // Ownership and state were validated above, so only the assigned Captain on an ARRIVED/WAITING booking can ever probe or consume the OTP.
      const check = verifyPickupOtp(id, otp!, { hash: booking.pickupOtpHash, expiresAt: booking.pickupOtpExpiresAt, attempts: booking.pickupOtpAttempts, lockedUntil: booking.pickupOtpLockedUntil });
      if (!check.ok) {
        await tx.booking.updateMany({ where: { id, flowState: { in: ["ARRIVED", "WAITING"] }, captainId: auth.user.id, pickupOtpAttempts: booking.pickupOtpAttempts }, data: { pickupOtpAttempts: check.attempts, pickupOtpLockedUntil: check.lockedUntil } });
        return { code: check.reason === "LOCKED" ? "OTP_LOCKED" as const : "OTP_INVALID" as const };
      }
    }
    const now = new Date();
    const to = transition.to;
    const data: Record<string, unknown> = { flowState: to, status: legacyStatus(to) };
    if (action === "arrive") data.arrivedAt = now;
    if (action === "startTrip") { data.tripStartedAt = now; data.pickupOtpHash = null; data.pickupOtpCiphertext = null; data.pickupOtpExpiresAt = null; data.pickupOtpAttempts = 0; data.pickupOtpLockedUntil = null; }
    if (action === "startReturn") data.returnStartedAt = now;
    if (to === "COMPLETED") { data.completedAt = now; data.pickupOtpHash = null; data.pickupOtpCiphertext = null; data.pickupOtpExpiresAt = null; }
    if (to === "CANCELLED") data.cancelledAt = now;
    if (transition.clearsCaptain) { data.captainId = null; data.acceptedAt = null; }
    if (action === "reassign" || action === "release") {
      const timeoutRaw = Number(process.env.BOOKING_REQUEST_TIMEOUT_MINUTES ?? 15);
      const timeoutMinutes = Number.isFinite(timeoutRaw) ? Math.min(60, Math.max(5, Math.floor(timeoutRaw))) : 15;
      data.dispatchRadiusKm = 0;
      data.dispatchExpiresAt = booking.mode === "SCHEDULED" && booking.scheduledAt
        ? new Date(booking.scheduledAt.getTime() + timeoutMinutes * 60_000)
        : new Date(now.getTime() + timeoutMinutes * 60_000);
    }
    if (action === "cancel" && role === "RIDER") data.riderCancelReason = reason;
    if (action === "cancel" && role === "CAPTAIN") data.captainCancelReason = reason;

    const update = await tx.booking.updateMany({ where: { id, flowState: booking.flowState, ...(role === "RIDER" && action === "cancel" ? { riderId: auth.user.id } : {}), ...(role === "CAPTAIN" ? { captainId: auth.user.id } : {}) }, data: data as never });
    if (update.count !== 1) return { code: "CHANGED" as const };
    if (action === "reassign" || action === "release" || to === "CANCELLED" || to === "COMPLETED") {
      await tx.dispatchOffer.updateMany({ where: { bookingId: id, status: { in: ["OFFERED", "ACCEPTED"] } }, data: { status: "WITHDRAWN", respondedAt: now } });
    }
    if (action === "cancel" && role === "CAPTAIN") {
      const penalty = Number(process.env.CAPTAIN_CANCEL_PENALTY_AMOUNT);
      await tx.penaltyLedger.create({ data: { captainId: auth.user.id, bookingId: id, amount: penalty, reason: `CAPTAIN_CANCEL:${reason}` } });
      await tx.captainProfile.update({ where: { userId: auth.user.id }, data: { penaltyDue: { increment: penalty }, penaltyLocked: true, online: false } });
    }
    await tx.bookingAuditLog.create({ data: { bookingId: id, actorId: auth.user.id, actorRole: role, event: action, fromState: booking.flowState, toState: to } });
    return { code: "OK" as const, state: to };
  });

  if (result.code === "OK") return NextResponse.json({ ok: true, status: result.state ? legacyStatus(result.state) : undefined, flowState: result.state });
  if (result.code === "NOT_FOUND") return NextResponse.json({ error: "Booking not found." }, { status: 404 });
  if (result.code === "OTP_LOCKED") return NextResponse.json({ error: "Pickup OTP is locked. Try again after 15 minutes." }, { status: 423 });
  if (result.code === "OTP_INVALID") return NextResponse.json({ error: "Invalid or expired pickup OTP." }, { status: 422 });
  if (result.code === "CHANGED") return NextResponse.json({ error: changed }, { status: 409 });
  return NextResponse.json({ error: `Action not allowed (${result.code}).` }, { status: 409 });
}
