import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { db } from "@/lib/db";
import { setSessionCookie } from "@/lib/auth";
import { loginInput } from "@/lib/validation";
import { rateLimited, clientIp } from "@/lib/ratelimit";
import { roleHome } from "@/lib/token";

// Compared against when the email is unknown, so response time does not reveal whether an account exists.
const DUMMY_HASH = bcrypt.hashSync("not-a-real-password", 12);
const WINDOW = 15 * 60_000;

export async function POST(req: Request) {
  if (rateLimited(`login:ip:${clientIp(req)}`, 30, WINDOW)) return NextResponse.json({ error: "Too many attempts. Try again later." }, { status: 429 });
  const p = loginInput.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: "Invalid email or password." }, { status: 400 });
  if (rateLimited(`login:email:${p.data.email}`, 8, WINDOW)) return NextResponse.json({ error: "Too many attempts. Try again later." }, { status: 429 });
  const u = await db.user.findUnique({ where: { email: p.data.email } });
  const ok = await bcrypt.compare(p.data.password, u?.passwordHash ?? DUMMY_HASH);
  if (!u || !ok || !u.active) return NextResponse.json({ error: "Invalid email or password." }, { status: 401 });
  await setSessionCookie(u.id, u.role);
  return NextResponse.json({ ok: true, role: u.role, home: roleHome(u.role) });
}
