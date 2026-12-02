import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { authorize } from "@/lib/auth";
import { createPickupOtp, decryptOtpForDelivery, encryptOtpForDelivery } from "@/lib/otp";
import { rateLimited } from "@/lib/ratelimit";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await authorize(["RIDER"]);
  if (!auth.user) return auth.error;
  const { id } = await params;
  if (rateLimited(`otp:${auth.user.id}:${id}`, 5, 60_000)) return NextResponse.json({ error: "Too many OTP requests. Try again later." }, { status: 429 });
  const booking = await db.booking.findFirst({ where: { id, riderId: auth.user.id, status: "ACCEPTED" }, select: { flowState: true, pickupOtpHash: true, pickupOtpCiphertext: true, pickupOtpExpiresAt: true, pickupOtpLockedUntil: true } });
  if (!booking) return NextResponse.json({ error: "Accepted booking not found." }, { status: 404 });
  if (!["ACCEPTED", "ARRIVING", "ARRIVED", "WAITING"].includes(booking.flowState)) return NextResponse.json({ error: "Pickup OTP is available only before the trip starts." }, { status: 409 });
  if (booking.pickupOtpLockedUntil && booking.pickupOtpLockedUntil > new Date()) return NextResponse.json({ error: "Pickup OTP is temporarily locked. Ask the Captain to retry after the lockout." }, { status: 423 });
  if (booking.pickupOtpHash && booking.pickupOtpCiphertext && booking.pickupOtpExpiresAt && booking.pickupOtpExpiresAt > new Date()) {
    return NextResponse.json({ otp: decryptOtpForDelivery(booking.pickupOtpCiphertext), expiresAt: booking.pickupOtpExpiresAt.toISOString() }, { headers: { "Cache-Control": "private, no-store, max-age=0" } });
  }
  const otp = createPickupOtp(id);
  const updated = await db.booking.updateMany({ where: { id, riderId: auth.user.id, status: "ACCEPTED", flowState: { in: ["ACCEPTED", "ARRIVING", "ARRIVED", "WAITING"] }, pickupOtpHash: booking.pickupOtpHash }, data: { pickupOtpHash: otp.hash, pickupOtpCiphertext: encryptOtpForDelivery(otp.code), pickupOtpExpiresAt: otp.expiresAt, pickupOtpAttempts: 0, pickupOtpLockedUntil: null } });
  if (updated.count !== 1) return NextResponse.json({ error: "Pickup OTP changed. Please retry." }, { status: 409 });
  return NextResponse.json({ otp: otp.code, expiresAt: otp.expiresAt.toISOString() }, { headers: { "Cache-Control": "private, no-store, max-age=0" } });
}
