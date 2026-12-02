import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { db } from "@/lib/db";
import { DISPATCH_RADII_KM, progressiveDispatchTiers, rankDispatchCandidates, type DispatchCandidate } from "@/lib/dispatch";
import { haversineKm, isValidLatLng } from "@/lib/gps";

export const dynamic = "force-dynamic";
const OFFER_WINDOW_MS = 25_000;
const MAX_BOOKINGS_PER_RUN = 100;

function authorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  const header = req.headers.get("authorization") ?? "";
  const expected = secret && secret.length >= 32 ? `Bearer ${secret}` : "";
  const actualBytes = Buffer.from(header);
  const expectedBytes = Buffer.from(expected);
  return expectedBytes.length > 0 && actualBytes.length === expectedBytes.length && timingSafeEqual(actualBytes, expectedBytes);
}

/**
 * Reserve one offer under booking + captain transaction locks.
 * This prevents overlapping cron invocations from creating parallel offers
 * for one booking or assigning multiple live offers to one captain. The Captain
 * lock key deliberately matches the acceptance route's lock key.
 */
async function reserveOffer(input: {
  bookingId: string;
  captainId: string;
  radiusKm: number;
  pickup: { lat: number; lng: number; area: string };
  now: Date;
}): Promise<boolean> {
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`dispatch-booking:${input.bookingId}`}))`;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${input.captainId}))`;

    const booking = await tx.booking.findUnique({
      where: { id: input.bookingId },
      select: { status: true, flowState: true },
    });
    if (!booking || booking.status !== "REQUESTED" || !["REQUESTED", "DISPATCHING"].includes(booking.flowState)) return false;
    if (booking.flowState === "REQUESTED") {
      await tx.booking.updateMany({ where: { id: input.bookingId, status: "REQUESTED", flowState: "REQUESTED" }, data: { flowState: "DISPATCHING" } });
      await tx.bookingAuditLog.create({ data: { bookingId: input.bookingId, actorRole: "SYSTEM", event: "startDispatch", fromState: "REQUESTED", toState: "DISPATCHING" } });
    }

    const activeBookingOffer = await tx.dispatchOffer.findFirst({
      where: { bookingId: input.bookingId, status: "OFFERED", expiresAt: { gt: input.now } },
      select: { id: true },
    });
    if (activeBookingOffer) return false;

    const activeCaptainOffer = await tx.dispatchOffer.findFirst({
      where: { captainId: input.captainId, status: "OFFERED", expiresAt: { gt: input.now } },
      select: { id: true },
    });
    if (activeCaptainOffer) return false;

    const profile = await tx.captainProfile.findUnique({
      where: { userId: input.captainId },
      select: {
        approvalStatus: true,
        online: true,
        penaltyLocked: true,
        penaltyDue: true,
        serviceAreas: true,
        user: {
          select: {
            active: true,
            location: { select: { lat: true, lng: true, updatedAt: true, accuracyM: true } },
            driven: { where: { status: "ACCEPTED" }, select: { id: true }, take: 1 },
          },
        },
      },
    });
    const location = profile?.user.location;
    const gpsAge = location ? input.now.getTime() - location.updatedAt.getTime() : Number.POSITIVE_INFINITY;
    const normalizeArea = (value: string) => value.normalize("NFC").trim().replace(/\s+/g, " ").toLocaleLowerCase("en-IN");
    const areaMatches = profile?.serviceAreas.some((area) => normalizeArea(area) === normalizeArea(input.pickup.area)) ?? false;
    const gpsValid = Boolean(location && isValidLatLng(location.lat, location.lng));
    const withinRadius = gpsValid && location ? haversineKm(location, input.pickup) <= input.radiusKm : false;
    if (
      !profile || !profile.user.active || profile.approvalStatus !== "APPROVED" || !profile.online || !areaMatches ||
      profile.penaltyLocked || profile.penaltyDue.greaterThan(0) || profile.user.driven.length > 0 ||
      !location || !gpsValid || !withinRadius || gpsAge < 0 || gpsAge > 3 * 60_000 || location.accuracyM < 0 || location.accuracyM > 100
    ) return false;

    const created = await tx.dispatchOffer.createMany({
      data: [{
        bookingId: input.bookingId,
        captainId: input.captainId,
        radiusKm: input.radiusKm,
        expiresAt: new Date(input.now.getTime() + OFFER_WINDOW_MS),
      }],
      skipDuplicates: true,
    });
    if (created.count !== 1) return false;

    const moved = await tx.booking.updateMany({
      where: { id: input.bookingId, status: "REQUESTED", flowState: "DISPATCHING" },
      data: { dispatchRadiusKm: input.radiusKm, flowState: "OFFERED" },
    });
    if (moved.count !== 1) {
      await tx.dispatchOffer.deleteMany({ where: { bookingId: input.bookingId, captainId: input.captainId, status: "OFFERED" } });
      return false;
    }
    await tx.bookingAuditLog.create({ data: { bookingId: input.bookingId, actorRole: "SYSTEM", event: "offer", fromState: "DISPATCHING", toState: "OFFERED", metadata: { captainId: input.captainId, radiusKm: input.radiusKm } } });
    return true;
  });
}

export async function POST(req: Request) {
  if (!authorized(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const now = new Date();
  const expiredOffers = await db.dispatchOffer.findMany({
    where: { status: "OFFERED", expiresAt: { lte: now } },
    select: { id: true, bookingId: true },
  });
  if (expiredOffers.length) {
    await db.dispatchOffer.updateMany({ where: { id: { in: expiredOffers.map((offer) => offer.id) }, status: "OFFERED" }, data: { status: "EXPIRED", respondedAt: now } });
    for (const bookingId of [...new Set(expiredOffers.map((offer) => offer.bookingId))]) {
      await db.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`dispatch-booking:${bookingId}`}))`;
        const reset = await tx.booking.updateMany({ where: { id: bookingId, status: "REQUESTED", flowState: "OFFERED" }, data: { flowState: "DISPATCHING" } });
        if (reset.count === 1) await tx.bookingAuditLog.create({ data: { bookingId, actorRole: "SYSTEM", event: "offerExpired", fromState: "OFFERED", toState: "DISPATCHING" } });
      });
    }
  }

  const timeoutRaw = Number(process.env.BOOKING_REQUEST_TIMEOUT_MINUTES ?? 15);
  const timeoutMinutes = Number.isFinite(timeoutRaw) ? Math.min(60, Math.max(5, Math.floor(timeoutRaw))) : 15;
  const timeoutAt = new Date(now.getTime() - timeoutMinutes * 60_000);
  const missingGpsAt = new Date(now.getTime() - 5 * 60_000);
  const timedOut = await db.booking.findMany({
    where: {
      status: "REQUESTED",
      OR: [
        { dispatchExpiresAt: { lte: now } },
        { dispatchExpiresAt: null, mode: "NOW", createdAt: { lte: timeoutAt } },
        { dispatchExpiresAt: null, mode: "SCHEDULED", scheduledAt: { lte: timeoutAt } },
        { createdAt: { lte: missingGpsAt }, OR: [{ pickupLat: null }, { pickupLng: null }, { pickupArea: null }] },
      ],
    },
    select: { id: true, flowState: true },
    take: 200,
  });
  for (const booking of timedOut) {
    await db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`dispatch-booking:${booking.id}`}))`;
      const expired = await tx.booking.updateMany({ where: { id: booking.id, status: "REQUESTED", flowState: booking.flowState }, data: { status: "EXPIRED", flowState: "EXPIRED", expiredAt: now } });
      if (expired.count === 1) {
        await tx.dispatchOffer.updateMany({ where: { bookingId: booking.id, status: "OFFERED" }, data: { status: "EXPIRED", respondedAt: now } });
        await tx.bookingAuditLog.create({ data: { bookingId: booking.id, actorRole: "SYSTEM", event: "expire", fromState: booking.flowState, toState: "EXPIRED", metadata: { reason: "DISPATCH_TIMEOUT_OR_MISSING_PICKUP_GPS" } } });
      }
    });
  }

  const bookings = await db.booking.findMany({
    where: {
      status: "REQUESTED",
      pickupLat: { not: null },
      pickupLng: { not: null },
      pickupArea: { not: null },
      OR: [{ mode: "NOW" }, { mode: "SCHEDULED", scheduledAt: { lte: new Date(now.getTime() + 4 * 60 * 60_000) } }],
    },
    orderBy: [{ scheduledAt: "asc" }, { createdAt: "asc" }],
    take: MAX_BOOKINGS_PER_RUN,
    include: { dispatchOffers: { select: { captainId: true, status: true } } },
  });

  const profiles = await db.captainProfile.findMany({
    where: { approvalStatus: "APPROVED", online: true, penaltyLocked: false, penaltyDue: 0, user: { is: { active: true } } },
    include: { user: { include: { location: true, driven: { where: { status: "ACCEPTED" }, select: { id: true } } } } },
  });
  const candidates: DispatchCandidate[] = profiles.map((profile) => ({
    id: profile.userId,
    active: profile.user.active,
    approved: profile.approvalStatus === "APPROVED",
    online: profile.online,
    penaltyLocked: profile.penaltyLocked || profile.penaltyDue.greaterThan(0),
    serviceAreas: profile.serviceAreas,
    gps: profile.user.location ? {
      lat: profile.user.location.lat,
      lng: profile.user.location.lng,
      accuracyM: profile.user.location.accuracyM,
      recordedAt: profile.user.location.updatedAt,
    } : null,
    declined: false,
    locked: false,
    hasActiveDuty: profile.user.driven.length > 0,
  }));

  let offersCreated = 0;
  const captainsOfferedThisRun = new Set<string>();

  for (const booking of bookings) {
    if (booking.pickupLat === null || booking.pickupLng === null || !booking.pickupArea) continue;
    if (booking.flowState === "REQUESTED") {
      await db.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`dispatch-booking:${booking.id}`}))`;
        const started = await tx.booking.updateMany({ where: { id: booking.id, status: "REQUESTED", flowState: "REQUESTED" }, data: { flowState: "DISPATCHING" } });
        if (started.count === 1) await tx.bookingAuditLog.create({ data: { bookingId: booking.id, actorRole: "SYSTEM", event: "startDispatch", fromState: "REQUESTED", toState: "DISPATCHING" } });
      });
    }
    const liveOffer = await db.dispatchOffer.findFirst({
      where: { bookingId: booking.id, status: "OFFERED", expiresAt: { gt: now } },
      select: { id: true },
    });
    if (liveOffer) continue;

    const alreadyContacted = new Set(booking.dispatchOffers.map((offer) => offer.captainId));
    const available = candidates
      .filter((candidate) => !captainsOfferedThisRun.has(candidate.id))
      .map((candidate) => ({
        ...candidate,
        declined: booking.dispatchOffers.some((offer) => offer.captainId === candidate.id && offer.status === "DECLINED"),
        locked: alreadyContacted.has(candidate.id),
      }));
    const ranked = rankDispatchCandidates(available, { lat: booking.pickupLat, lng: booking.pickupLng, area: booking.pickupArea }, now);
    const tiers = progressiveDispatchTiers(ranked);
    const requestedRadius = booking.dispatchRadiusKm || DISPATCH_RADII_KM[0];
    // Re-scan from the nearest ring after every failed/expired offer. Captains
    // who were never actually offered may have become free since the last run.
    const startIndex = 0;
    let reserved = false;

    for (let index = startIndex; index < DISPATCH_RADII_KM.length && !reserved; index += 1) {
      for (const candidate of tiers[index]) {
        if (captainsOfferedThisRun.has(candidate.id)) continue;
        reserved = await reserveOffer({
          bookingId: booking.id,
          captainId: candidate.id,
          radiusKm: DISPATCH_RADII_KM[index],
          pickup: { lat: booking.pickupLat, lng: booking.pickupLng, area: booking.pickupArea },
          now,
        });
        if (reserved) {
          captainsOfferedThisRun.add(candidate.id);
          offersCreated += 1;
          break;
        }
      }
    }

    const offerNowActive = await db.dispatchOffer.findFirst({
      where: { bookingId: booking.id, status: "OFFERED", expiresAt: { gt: now } },
      select: { id: true },
    });
    if (!reserved && !offerNowActive) {
      const nextRadius = DISPATCH_RADII_KM.find((radius) => radius > requestedRadius);
      if (nextRadius !== undefined) {
        await db.booking.updateMany({
          where: { id: booking.id, status: "REQUESTED", dispatchRadiusKm: booking.dispatchRadiusKm },
          data: { dispatchRadiusKm: nextRadius },
        });
      }
    }
  }

  return NextResponse.json({ ok: true, bookingsChecked: bookings.length, offersCreated });
}
