import { NextResponse } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { authorize } from "@/lib/auth";

const input = z.object({ action: z.enum(["SETTLE", "WAIVE"]), ledgerId: z.string().min(1) });
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await authorize(["ADMIN"]);
  if (!auth.user) return auth.error;
  const { id } = await params;
  const parsed = input.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid penalty resolution." }, { status: 400 });
  const result = await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${id}))`;
    const ledger = await tx.penaltyLedger.findFirst({ where: { id: parsed.data.ledgerId, captainId: id, settledAt: null, waivedAt: null } });
    if (!ledger) return false;
    const now = new Date();
    await tx.penaltyLedger.update({ where: { id: ledger.id }, data: parsed.data.action === "SETTLE" ? { settledAt: now } : { waivedAt: now, waivedById: auth.user.id } });
    const outstanding = await tx.penaltyLedger.aggregate({ where: { captainId: id, settledAt: null, waivedAt: null }, _sum: { amount: true } });
    // BUG FIX: `?? 0` produced a number, so `.greaterThan` threw a TypeError (and rolled back) when the LAST penalty was settled/waived.
    const due = outstanding._sum.amount ?? new Prisma.Decimal(0);
    await tx.captainProfile.updateMany({ where: { userId: id }, data: { penaltyDue: due, penaltyLocked: due.greaterThan(0) } });
    return true;
  });
  return result ? NextResponse.json({ ok: true }) : NextResponse.json({ error: "Pending penalty record not found." }, { status: 404 });
}
