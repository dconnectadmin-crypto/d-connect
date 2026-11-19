import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { db } from "@/lib/db";
import { setSessionCookie } from "@/lib/auth";
import { registerInput, firstError } from "@/lib/validation";
import { rateLimited, clientIp } from "@/lib/ratelimit";

// Public sign-up creates RIDER accounts only. Captains and Admins are created by an Admin.
export async function POST(req: Request) {
  if (rateLimited(`register:ip:${clientIp(req)}`, 10, 60 * 60_000)) return NextResponse.json({ error: "Too many attempts. Try again later." }, { status: 429 });
  const p = registerInput.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: firstError(p.error) }, { status: 400 });
  try {
    const u = await db.user.create({ data: { name: p.data.name, email: p.data.email, passwordHash: await bcrypt.hash(p.data.password, 12), role: "RIDER" } });
    await setSessionCookie(u.id, u.role);
    return NextResponse.json({ ok: true, role: u.role, home: "/rider" }, { status: 201 });
  } catch (e) {
    if ((e as { code?: string }).code === "P2002") return NextResponse.json({ error: "Could not register with these details." }, { status: 409 });
    return NextResponse.json({ error: "Could not create the account." }, { status: 500 });
  }
}
