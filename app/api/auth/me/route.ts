import { NextResponse } from "next/server";
import { getUser } from "@/lib/auth";
export async function GET() {
  const u = await getUser();
  return u ? NextResponse.json(u) : NextResponse.json({ error: "Please sign in." }, { status: 401 });
}
