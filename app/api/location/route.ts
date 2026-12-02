import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { authorize } from "@/lib/auth";
import { locationInput } from "@/lib/validation";
import { rateLimited } from "@/lib/ratelimit";
import type { LocationDTO } from "@/lib/types";

const STALE_MS = 60_000;

// GET: RIDER sees only the captain(s) of THEIR OWN bookings that are ACCEPTED; ADMIN sees all active captains; CAPTAIN sees only themself.
export async function GET() {
  const a = await authorize(["RIDER", "CAPTAIN", "ADMIN"]);
  if (!a.user) return a.error;
  let ids: string[] | null = null;
  if (a.user.role === "RIDER") {
    const rows = await db.booking.findMany({ where: { riderId: a.user.id, status: "ACCEPTED", captainId: { not: null } }, select: { captainId: true } });
    const riderCaptainIds = rows
      .map((row: { captainId: string | null }) => row.captainId)
      .filter((captainId: string | null): captainId is string => captainId !== null);
    if (riderCaptainIds.length === 0) return NextResponse.json([] as LocationDTO[]);
    ids = riderCaptainIds;
  } else if (a.user.role === "CAPTAIN") ids = [a.user.id];
  const locs = await db.captainLocation.findMany({ where: ids ? { captainId: { in: ids } } : {}, include: { captain: { select: { name: true, active: true } } }, orderBy: { updatedAt: "desc" }, take: 200 });
  const out: LocationDTO[] = locs.filter(l => l.captain.active).map(l => ({
    captainId: l.captainId, name: l.captain.name, lat: l.lat, lng: l.lng, heading: l.heading, updatedAt: l.updatedAt.toISOString(), stale: Date.now() - l.updatedAt.getTime() > STALE_MS,
  }));
  return NextResponse.json(out);
}

// POST/DELETE: a captain shares / stops sharing their own location. updatedAt is set by the database, so freshness cannot be faked.
export async function POST(req: Request) {
  const a = await authorize(["CAPTAIN"]);
  if (!a.user) return a.error;
  if (rateLimited(`loc:${a.user.id}`, 40, 60_000)) return NextResponse.json({ error: "Too many updates." }, { status: 429 });
  const p = locationInput.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: "Invalid location." }, { status: 400 });
  const { lat, lng, heading, accuracyM } = p.data;
  if (accuracyM > 100) return NextResponse.json({ error: "GPS accuracy must be 100 metres or better." }, { status: 422 });

  // Location pings must never switch a Captain back online. Lock the profile row
  // with a conditional update so an in-flight ping cannot race Go Offline.
  const userId = a.user.id;
  const saved = await db.$transaction(async (tx) => {
    const eligible = await tx.captainProfile.updateMany({
      where: { userId, online: true, approvalStatus: "APPROVED", penaltyLocked: false, penaltyDue: { lte: 0 } },
      data: { updatedAt: new Date() },
    });
    if (eligible.count !== 1) return false;
    await tx.captainLocation.upsert({
      where: { captainId: userId },
      create: { captainId: userId, lat, lng, heading: heading ?? null, accuracyM },
      update: { lat, lng, heading: heading ?? null, accuracyM },
    });
    return true;
  });
  if (!saved) return NextResponse.json({ error: "Go Online first. Location updates cannot change your availability." }, { status: 409 });
  return NextResponse.json({ ok: true });
}
export async function DELETE() {
  const a = await authorize(["CAPTAIN"]);
  if (!a.user) return a.error;
  // Update the availability row first. Concurrent GPS updates conditionally
  // lock/check this same row, so a late ping cannot recreate a live location.
  const userId = a.user.id;
  await db.$transaction(async (tx) => {
    await tx.captainProfile.updateMany({ where: { userId }, data: { online: false } });
    await tx.captainLocation.deleteMany({ where: { captainId: userId } });
  });
  return NextResponse.json({ ok: true });
}
