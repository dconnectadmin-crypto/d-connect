import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { authorize } from "@/lib/auth";
import { rateLimited } from "@/lib/ratelimit";

// Availability is an explicit Captain action; GPS pings cannot enable it.
export async function POST() {
  const a = await authorize(["CAPTAIN"]);
  if (!a.user) return a.error;
  if (rateLimited(`online:${a.user.id}`, 10, 60_000)) {
    return NextResponse.json({ error: "Too many availability changes. Please wait." }, { status: 429 });
  }
  const profile = await db.captainProfile.findUnique({ where: { userId: a.user.id } });
  if (!profile || profile.approvalStatus !== "APPROVED") {
    return NextResponse.json({ error: "Captain approval is required before going online." }, { status: 403 });
  }
  if (profile.penaltyLocked || profile.penaltyDue.greaterThan(0)) {
    return NextResponse.json({ error: "Settle the pending cancellation penalty before going online." }, { status: 423 });
  }
  const result = await db.captainProfile.updateMany({
    where: { userId: a.user.id, approvalStatus: "APPROVED", penaltyLocked: false, penaltyDue: { lte: 0 } },
    data: { online: true },
  });
  if (result.count !== 1) return NextResponse.json({ error: "Captain is not eligible to go online." }, { status: 409 });
  return NextResponse.json({ ok: true });
}

export async function DELETE() {
  const a = await authorize(["CAPTAIN"]);
  if (!a.user) return a.error;
  const userId = a.user.id;
  await db.$transaction(async (tx) => {
    await tx.captainProfile.updateMany({ where: { userId }, data: { online: false } });
    await tx.captainLocation.deleteMany({ where: { captainId: userId } });
  });
  return NextResponse.json({ ok: true });
}
