import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { authorize } from "@/lib/auth";
import { bookingInput, firstError } from "@/lib/validation";
import { bookingInclude, toDTO } from "@/lib/booking";
import { quote } from "@/lib/fare";
import { routeDistanceKm } from "@/lib/distance";
import { rateLimited } from "@/lib/ratelimit";

export async function GET() {
  const a = await authorize(["RIDER", "CAPTAIN", "ADMIN"]);
  if (a.error) return a.error;
  const where: Prisma.BookingWhereInput =
    a.user.role === "RIDER" ? { riderId: a.user.id } : a.user.role === "CAPTAIN" ? { OR: [{ status: "REQUESTED" }, { captainId: a.user.id }] } : {};
  const rows = await db.booking.findMany({ where, include: bookingInclude, orderBy: { createdAt: "desc" }, take: 100 });
  return NextResponse.json(rows.map(toDTO));
}

export async function POST(req: Request) {
  const a = await authorize(["RIDER"]);
  if (a.error) return a.error;
  if (rateLimited(`book:${a.user.id}`, 10, 60_000)) return NextResponse.json({ error: "Too many requests. Please wait a moment." }, { status: 429 });
  const p = bookingInput.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: firstError(p.error) }, { status: 400 });
  const d = p.data;
  if (d.type === "ROUND_TRIP" && !d.returnAt) return NextResponse.json({ error: "Return time is required for a round trip." }, { status: 400 });
  if (d.returnAt && new Date(d.returnAt).getTime() <= Date.now()) return NextResponse.json({ error: "Return time must be in the future." }, { status: 400 });
  // Duplicate-submit guard: the same open request created in the last 2 minutes.
  const dup = await db.booking.findFirst({ where: { riderId: a.user.id, pickup: d.pickup, destination: d.destination, status: "REQUESTED", createdAt: { gt: new Date(Date.now() - 120_000) } } });
  if (dup) return NextResponse.json({ error: "This booking was already placed." }, { status: 409 });
  // Server-side distance wins over anything the client sent; the client value is only a fallback when no maps key is configured.
  const km = (await routeDistanceKm(d.pickup, d.destination)) ?? d.distanceKm;
  if (km == null) return NextResponse.json({ error: "Please enter the distance in km." }, { status: 400 });
  const q = quote(km, d.category, d.type === "ROUND_TRIP", d.waitHours);
  const total = Math.round(q.total * 100) / 100;
  const b = await db.booking.create({
    data: { riderId: a.user.id, pickup: d.pickup, destination: d.destination, type: d.type, returnAt: d.returnAt ? new Date(d.returnAt) : null, category: d.category, distanceKm: km, waitHours: d.waitHours, total },
    include: bookingInclude,
  });
  return NextResponse.json(toDTO(b), { status: 201 });
}
