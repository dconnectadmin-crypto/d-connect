import "server-only";
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";

const OTP_TTL_MS = 10 * 60_000;
const MAX_ATTEMPTS = 5;
const LOCK_MS = 15 * 60_000;

function requiredSecret(name: "OTP_HMAC_SECRET" | "OTP_ENCRYPTION_SECRET"): string {
  const value = process.env[name];
  if (!value || value.length < 32) throw new Error(`${name} must contain at least 32 characters.`);
  return value;
}
function digest(bookingId: string, code: string): Buffer {
  return createHmac("sha256", requiredSecret("OTP_HMAC_SECRET")).update(`${bookingId}:${code}`).digest();
}
export function createPickupOtp(bookingId: string, now = new Date()): { code: string; hash: string; expiresAt: Date } {
  const code = randomInt(0, 10_000).toString().padStart(4, "0");
  return { code, hash: digest(bookingId, code).toString("hex"), expiresAt: new Date(now.getTime() + OTP_TTL_MS) };
}
export type OtpAttemptState = { attempts: number; lockedUntil: Date | null; expiresAt: Date | null; hash: string | null };
export type OtpCheck = { ok: true; attempts: number; lockedUntil: null } | { ok: false; attempts: number; lockedUntil: Date | null; reason: "INVALID" | "EXPIRED" | "LOCKED" | "MISMATCH" };
export function verifyPickupOtp(bookingId: string, code: string, state: OtpAttemptState, now = new Date()): OtpCheck {
  if (state.lockedUntil && state.lockedUntil > now) return { ok: false, attempts: state.attempts, lockedUntil: state.lockedUntil, reason: "LOCKED" };
  if (!state.hash || !state.expiresAt || !/^\d{4}$/.test(code)) return { ok: false, attempts: state.attempts, lockedUntil: null, reason: "INVALID" };
  if (state.expiresAt <= now) return { ok: false, attempts: state.attempts, lockedUntil: null, reason: "EXPIRED" };
  const expected = Buffer.from(state.hash, "hex");
  const actual = digest(bookingId, code);
  const matched = expected.length === actual.length && timingSafeEqual(expected, actual);
  if (matched) return { ok: true, attempts: 0, lockedUntil: null };
  const attempts = state.attempts + 1;
  return { ok: false, attempts, lockedUntil: attempts >= MAX_ATTEMPTS ? new Date(now.getTime() + LOCK_MS) : null, reason: attempts >= MAX_ATTEMPTS ? "LOCKED" : "MISMATCH" };
}

function encryptionKey(): Buffer {
  return createHash("sha256").update(requiredSecret("OTP_ENCRYPTION_SECRET")).digest();
}
export function encryptOtpForDelivery(code: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(code, "utf8"), cipher.final()]);
  return [iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), encrypted.toString("base64url")].join(".");
}
export function decryptOtpForDelivery(value: string): string {
  const [ivPart, tagPart, dataPart] = value.split(".");
  if (!ivPart || !tagPart || !dataPart) throw new Error("Invalid OTP ciphertext.");
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(ivPart, "base64url"));
  decipher.setAuthTag(Buffer.from(tagPart, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(dataPart, "base64url")), decipher.final()]).toString("utf8");
}
