import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { authorize } from "@/lib/auth";
import { bookingAction } from "@/lib/validation";
import { roleMayDo, allowedFrom, nextStatus } from "@/lib/transitions";

const FRESH_MS = 60_000; // a captain must have shared GPS within the last 60 s to accept

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const a = await authorize(["RIDER", "CAPTAIN", "ADMIN"]);
  if (a.error) return a.error;
  const { id } = await params;
  const p = bookingAction.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  const { action } = p.data;
  const role = a.user.role;
  if (!roleMayDo(role, action)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const from = allowedFrom(role, action);
  const to = nextStatus(action);
  const changed = "Booking changed. Please refresh.";

  if (action === "accept") {
    const loc = await db.captainLocation.findUnique({ where: { captainId: a.user.id } });
    if (!loc || Date.now() - loc.updatedAt.getTime() > FRESH_MS) return NextResponse.json({ error: "Go online and share a fresh GPS location first." }, { status: 409 });
    const count = await db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${a.user.id}))`; // serialise this captain's accepts
      if ((await tx.booking.count({ where: { captainId: a.user.id, status: "ACCEPTED" } })) > 0) return -1;
      return (await tx.booking.updateMany({ where: { id, status: { in: from }, captainId: null }, data: { status: to, captainId: a.user.id, acceptedAt: new Date() } })).count;
    });
    if (count === -1) return NextResponse.json({ error: "Finish your current duty first." }, { status: 409 });
    return count === 1 ? NextResponse.json({ ok: true, status: to }) : NextResponse.json({ error: changed }, { status: 409 });
  }

  const where: Prisma.BookingWhereInput = { id, status: { in: from } };
  if (action === "complete") where.captainId = a.user.id;
  if (action === "cancel" && role === "RIDER") where.riderId = a.user.id;
  const data: Prisma.BookingUpdateManyMutationInput = action === "complete" ? { status: to, completedAt: new Date() } : { status: to, cancelledAt: new Date() };
  const r = await db.booking.updateMany({ where, data });
  return r.count === 1 ? NextResponse.json({ ok: true, status: to }) : NextResponse.json({ error: changed }, { status: 409 });
}
