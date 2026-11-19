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
  if (a.error) return a.error;
  let ids: string[] | null = null;
  if (a.user.role === "RIDER") {
    const rows = await db.booking.findMany({ where: { riderId: a.user.id, status: "ACCEPTED", captainId: { not: null } }, select: { captainId: true } });
    ids = rows.map(r => r.captainId!).filter(Boolean);
    if (ids.length === 0) return NextResponse.json([] as LocationDTO[]);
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
  if (a.error) return a.error;
  if (rateLimited(`loc:${a.user.id}`, 40, 60_000)) return NextResponse.json({ error: "Too many updates." }, { status: 429 });
  const p = locationInput.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: "Invalid location." }, { status: 400 });
  const { lat, lng, heading } = p.data;
  await db.captainLocation.upsert({ where: { captainId: a.user.id }, create: { captainId: a.user.id, lat, lng, heading: heading ?? null }, update: { lat, lng, heading: heading ?? null } });
  return NextResponse.json({ ok: true });
}
export async function DELETE() {
  const a = await authorize(["CAPTAIN"]);
  if (a.error) return a.error;
  await db.captainLocation.deleteMany({ where: { captainId: a.user.id } });
  return NextResponse.json({ ok: true });
}
