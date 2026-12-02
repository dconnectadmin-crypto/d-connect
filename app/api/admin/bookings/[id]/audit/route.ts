import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { authorize } from "@/lib/auth";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await authorize(["ADMIN"]);
  if (!auth.user) return auth.error;
  const { id } = await params;
  const exists = await db.booking.findUnique({ where: { id }, select: { id: true } });
  if (!exists) return NextResponse.json({ error: "Booking not found." }, { status: 404 });
  const logs = await db.bookingAuditLog.findMany({
    where: { bookingId: id },
    orderBy: { createdAt: "desc" },
    take: 100,
    select: { id: true, actorId: true, actorRole: true, event: true, fromState: true, toState: true, metadata: true, createdAt: true },
  });
  return NextResponse.json(logs.map((entry) => ({ ...entry, createdAt: entry.createdAt.toISOString() })), { headers: { "Cache-Control": "private, no-store, max-age=0" } });
}
