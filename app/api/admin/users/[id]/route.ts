import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { authorize } from "@/lib/auth";

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await authorize(["ADMIN"]);
  if (!auth.user) return auth.error;
  const { id } = await params;
  const parsed = z.object({ active: z.boolean() }).safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  if (id === auth.user.id) return NextResponse.json({ error: "You cannot disable your own account." }, { status: 400 });
  const target = await db.user.findUnique({ where: { id }, select: { id: true, role: true } });
  if (!target) return NextResponse.json({ error: "User not found." }, { status: 404 });
  const result = await db.$transaction(async (tx) => {
    if (target.role === "CAPTAIN") await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${id}))`;
    const updated = await tx.user.updateMany({ where: { id }, data: { active: parsed.data.active } });
    if (updated.count !== 1) return false;
    if (target.role === "CAPTAIN" && !parsed.data.active) {
      await tx.captainProfile.updateMany({ where: { userId: id }, data: { online: false } });
      await tx.captainLocation.deleteMany({ where: { captainId: id } });
    }
    return true;
  });
  return result ? NextResponse.json({ ok: true }) : NextResponse.json({ error: "User not found." }, { status: 404 });
}
