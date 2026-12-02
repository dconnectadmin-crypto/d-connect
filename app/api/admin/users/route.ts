import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { db } from "@/lib/db";
import { authorize } from "@/lib/auth";
import { adminCreateUser, firstError } from "@/lib/validation";

const MAX_ADMINS = 10; // counts ALL admin rows, disabled ones included (conservative policy)

export async function GET() {
  const a = await authorize(["ADMIN"]);
  if (!a.user) return a.error;
  const rows = await db.user.findMany({ orderBy: { createdAt: "desc" }, take: 200, select: { id: true, name: true, email: true, role: true, active: true, createdAt: true } });
  return NextResponse.json(rows.map(u => ({ ...u, createdAt: u.createdAt.toISOString() })));
}

export async function POST(req: Request) {
  const a = await authorize(["ADMIN"]);
  if (!a.user) return a.error;
  const p = adminCreateUser.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: firstError(p.error) }, { status: 400 });
  const passwordHash = await bcrypt.hash(p.data.password, 12);
  let id = "";
  try {
    await db.$transaction(async (tx) => {
      if (p.data.role === "ADMIN") {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(7001)`; // simultaneous admin creations cannot exceed the limit
        if ((await tx.user.count({ where: { role: "ADMIN" } })) >= MAX_ADMINS) throw new Error("ADMIN_LIMIT");
      }
      id = (await tx.user.create({ data: { name: p.data.name, email: p.data.email, passwordHash, role: p.data.role }, select: { id: true } })).id;
      if (p.data.role === "CAPTAIN") await tx.captainProfile.create({ data: { userId: id } });
    });
  } catch (e) {
    if ((e as Error).message === "ADMIN_LIMIT") return NextResponse.json({ error: `At most ${MAX_ADMINS} admin accounts are allowed.` }, { status: 409 });
    if ((e as { code?: string }).code === "P2002") return NextResponse.json({ error: "That email is already registered." }, { status: 409 });
    return NextResponse.json({ error: "Could not create the user." }, { status: 500 });
  }
  return NextResponse.json({ ok: true, id }, { status: 201 });
}
