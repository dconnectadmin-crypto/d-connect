import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { authorize } from "@/lib/auth";

const input = z.object({
  approvalStatus: z.enum(["PENDING", "APPROVED", "REJECTED"]).optional(),
  serviceAreas: z.array(z.string().trim().min(2).max(100)).max(100).optional(),
}).refine((value) => value.approvalStatus !== undefined || value.serviceAreas !== undefined);

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await authorize(["ADMIN"]);
  if (!auth.user) return auth.error;
  const { id } = await params;
  const parsed = input.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid captain approval or service area input." }, { status: 400 });
  const captain = await db.user.findFirst({ where: { id, role: "CAPTAIN" }, select: { id: true } });
  if (!captain) return NextResponse.json({ error: "Captain not found." }, { status: 404 });

  const profile = await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${id}))`;
    const updated = await tx.captainProfile.upsert({
      where: { userId: id },
      create: { userId: id, approvalStatus: parsed.data.approvalStatus ?? "PENDING", serviceAreas: parsed.data.serviceAreas ?? [], approvedAt: parsed.data.approvalStatus === "APPROVED" ? new Date() : null },
      update: { ...parsed.data, ...(parsed.data.approvalStatus === "APPROVED" ? { approvedAt: new Date() } : {}), ...(parsed.data.approvalStatus && parsed.data.approvalStatus !== "APPROVED" ? { online: false } : {}) },
    });
    if (updated.approvalStatus !== "APPROVED") await tx.captainLocation.deleteMany({ where: { captainId: id } });
    return updated;
  });
  return NextResponse.json({ ok: true, approvalStatus: profile.approvalStatus, serviceAreas: profile.serviceAreas, online: profile.online });
}
