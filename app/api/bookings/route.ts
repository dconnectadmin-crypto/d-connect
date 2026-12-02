import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { authorize } from "@/lib/auth";
import { bookingInput, firstError } from "@/lib/validation";
import { bookingInclude, toDTO } from "@/lib/booking";
import { quote } from "@/lib/fare";
import { routeDistanceKm } from "@/lib/distance";
import { rateLimited } from "@/lib/ratelimit";
import { validateScheduledAt, intervalsConflict } from "@/lib/bookingPolicy";

export async function GET() {
  const a = await authorize(["RIDER", "CAPTAIN", "ADMIN"]);
  if (!a.user) return a.error;
  let where: Prisma.BookingWhereInput = a.user.role === "RIDER" ? { riderId: a.user.id } : a.user.role === "CAPTAIN" ? { captainId: a.user.id } : {};
  if (a.user.role === "CAPTAIN") {
    const profile = await db.captainProfile.findUnique({ where: { userId: a.user.id } });
    if (profile?.approvalStatus === "APPROVED" && profile.online && !profile.penaltyLocked && !profile.penaltyDue.greaterThan(0)) {
      where = { OR: [{ status: "REQUESTED", dispatchOffers: { some: { captainId: a.user.id, status: "OFFERED", expiresAt: { gt: new Date() } } } }, { captainId: a.user.id }] };
    }
  }
  const rows = await db.booking.findMany({ where, include: bookingInclude, orderBy: { createdAt: "desc" }, take: 100 });
  return NextResponse.json(rows.map(toDTO));
}

export async function POST(req: Request) {
  const a = await authorize(["RIDER"]);
  if (!a.user) return a.error;
  if (rateLimited(`book:${a.user.id}`, 10, 60_000)) return NextResponse.json({ error: "Too many requests. Please wait a moment." }, { status: 429 });
  const p = bookingInput.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: firstError(p.error) }, { status: 400 });
  const d = p.data;
  if (d.mode === "SCHEDULED" && (!d.scheduledAt || !validateScheduledAt(new Date(d.scheduledAt), new Date()))) return NextResponse.json({ error: "Scheduled bookings must be within the next 7 days." }, { status: 400 });
  if (!d.pickupArea || d.pickupLat === undefined || d.pickupLng === undefined || d.pickupAccuracyM === undefined) return NextResponse.json({ error: "Pickup GPS and service area are required so nearby Captains can be found." }, { status: 422 });
  if (d.mode === "NOW" && d.scheduledAt) return NextResponse.json({ error: "A scheduled time is only valid for scheduled bookings." }, { status: 400 });
  if (d.type === "ROUND_TRIP" && !d.returnAt) return NextResponse.json({ error: "Return time is required for a round trip." }, { status: 400 });
  if (d.returnAt && new Date(d.returnAt).getTime() <= Date.now()) return NextResponse.json({ error: "Return time must be in the future." }, { status: 400 });
  const idempotencyKey = req.headers.get("Idempotency-Key");
  if (idempotencyKey && !/^[A-Za-z0-9._:-]{8,128}$/.test(idempotencyKey)) return NextResponse.json({ error: "Invalid Idempotency-Key header." }, { status: 400 });
  if (idempotencyKey) {
    const previous = await db.idempotencyRecord.findUnique({ where: { userId_route_key: { userId: a.user.id, route: "/api/bookings", key: idempotencyKey } } });
    if (previous?.response) return NextResponse.json(previous.response, { status: 200, headers: { "Idempotency-Replayed": "true" } });
  }
  // Compatibility guard for clients that have not yet started sending Idempotency-Key.
  if (!idempotencyKey) {
    const dup = await db.booking.findFirst({ where: { riderId: a.user.id, pickup: d.pickup, destination: d.destination, status: "REQUESTED", createdAt: { gt: new Date(Date.now() - 120_000) } } });
    if (dup) return NextResponse.json({ error: "This booking was already placed." }, { status: 409 });
  }
  // Fare and distance are derived only from the server-side route provider.
  const km = await routeDistanceKm(d.pickup, d.destination);
  if (km == null) return NextResponse.json({ error: "Server route distance is unavailable. Please try again later." }, { status: 503 });
  const q = quote(km, d.category, d.type === "ROUND_TRIP", d.waitHours);
  const total = Math.round(q.total * 100) / 100;
  const scheduledAt = d.mode === "SCHEDULED" && d.scheduledAt ? new Date(d.scheduledAt) : new Date();
  if (d.returnAt && new Date(d.returnAt).getTime() <= scheduledAt.getTime()) return NextResponse.json({ error: "Return time must be after the scheduled pickup time." }, { status: 400 });
  const scheduleDistanceKm = d.type === "ROUND_TRIP" ? km * 2 : km;
  const estimatedMinutes = Math.max(30, Math.ceil((scheduleDistanceKm / 35) * 60) + (d.waitHours * 60));
  const expectedDurationMinutes = d.type === "ROUND_TRIP" && d.returnAt
    ? Math.max(estimatedMinutes, Math.ceil((new Date(d.returnAt).getTime() - scheduledAt.getTime()) / 60_000))
    : estimatedMinutes;
  const intervalEnd = new Date(scheduledAt.getTime() + expectedDurationMinutes * 60_000);
  const timeoutRaw = Number(process.env.BOOKING_REQUEST_TIMEOUT_MINUTES ?? 15);
  const timeoutMinutes = Number.isFinite(timeoutRaw) ? Math.min(60, Math.max(5, Math.floor(timeoutRaw))) : 15;
  const dispatchExpiresAt = new Date(scheduledAt.getTime() + timeoutMinutes * 60_000);
  try {
    const dto = await db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${a.user.id}))`;
      // Race-safe duplicate guard: the pre-check outside the transaction cannot stop two simultaneous requests, this one can
      // because every booking creation by this rider is serialized by the advisory lock above.
      if (!idempotencyKey) {
        const duplicate = await tx.booking.findFirst({ where: { riderId: a.user.id, pickup: d.pickup, destination: d.destination, status: "REQUESTED", createdAt: { gt: new Date(Date.now() - 120_000) } }, select: { id: true } });
        if (duplicate) throw new Error("DUPLICATE_BOOKING");
      }
      if (d.mode === "SCHEDULED") {
        const existing = await tx.booking.findMany({ where: { riderId: a.user.id, mode: "SCHEDULED", status: { in: ["REQUESTED", "ACCEPTED"] }, scheduledAt: { not: null } }, select: { scheduledAt: true, expectedDurationMinutes: true, distanceKm: true, type: true } });
        const conflict = existing.some((booking) => {
          if (!booking.scheduledAt) return false;
          return intervalsConflict(
            { start: scheduledAt, end: intervalEnd, distanceKm: scheduleDistanceKm },
            { start: booking.scheduledAt, end: new Date(booking.scheduledAt.getTime() + booking.expectedDurationMinutes * 60_000), distanceKm: booking.distanceKm * (booking.type === "ROUND_TRIP" ? 2 : 1) },
          );
        });
        if (conflict) throw new Error("SCHEDULE_CONFLICT");
      }
      const booking = await tx.booking.create({
        data: { riderId: a.user.id, pickup: d.pickup, pickupArea: d.pickupArea ?? d.pickup, destination: d.destination, type: d.type, returnAt: d.returnAt ? new Date(d.returnAt) : null, category: d.category, distanceKm: km, waitHours: d.waitHours, total, mode: d.mode, scheduledAt: d.mode === "SCHEDULED" ? scheduledAt : null, expectedDurationMinutes, pickupLat: d.pickupLat, pickupLng: d.pickupLng, pickupAccuracyM: d.pickupAccuracyM, dispatchRadiusKm: 0, dispatchExpiresAt },
        include: bookingInclude,
      });
      const response = toDTO(booking);
      await tx.bookingAuditLog.create({ data: { bookingId: booking.id, actorId: a.user.id, actorRole: "RIDER", event: "create", fromState: null, toState: "REQUESTED" } });
      if (idempotencyKey) await tx.idempotencyRecord.create({ data: { userId: a.user.id, route: "/api/bookings", key: idempotencyKey, response: response as Prisma.InputJsonValue, expiresAt: new Date(Date.now() + 24 * 60 * 60_000) } });
      return response;
    });
    return NextResponse.json(dto, { status: 201 });
  } catch (error) {
    if (error instanceof Error && error.message === "DUPLICATE_BOOKING") return NextResponse.json({ error: "This booking was already placed." }, { status: 409 });
    if (error instanceof Error && error.message === "SCHEDULE_CONFLICT") return NextResponse.json({ error: "This scheduled pickup conflicts with another booking and its buffer time." }, { status: 409 });
    if (idempotencyKey) {
      const previous = await db.idempotencyRecord.findUnique({ where: { userId_route_key: { userId: a.user.id, route: "/api/bookings", key: idempotencyKey } } });
      if (previous?.response) return NextResponse.json(previous.response, { status: 200, headers: { "Idempotency-Replayed": "true" } });
    }
    return NextResponse.json({ error: "Could not create booking. Please retry." }, { status: 500 });
  }
}
