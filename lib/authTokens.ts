// Pure helpers for password-reset / email-verification tokens, session versioning and password rules.
// Uses Web Crypto (available in Node 18+, Edge and browsers). Store ONLY tokenHash in the database.
export type AuthTokenType = "PASSWORD_RESET" | "EMAIL_VERIFY";
export const TTL_MS: Record<AuthTokenType, number> = { PASSWORD_RESET: 30 * 60_000, EMAIL_VERIFY: 24 * 60 * 60_000 };   // proposals

const b64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export function newTokenValue(): string { const b = new Uint8Array(32); crypto.getRandomValues(b); return b64url(b); }   // 256 bits
export async function hashToken(token: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return [...new Uint8Array(d)].map(x => x.toString(16).padStart(2, "0")).join("");
}
/** The raw `token` goes to the user (email link) and is never stored; `tokenHash` + `expiresAt` go to the DB. */
export async function issueToken(type: AuthTokenType, now: Date) {
  const token = newTokenValue();
  return { token, tokenHash: await hashToken(token), type, expiresAt: new Date(now.getTime() + TTL_MS[type]) };
}

export type TokenRow = { type: AuthTokenType; expiresAt: Date; usedAt: Date | null };
/** Missing and wrong-type tokens look identical (INVALID) so callers cannot probe which tokens exist. */
export function checkTokenRow(row: TokenRow | null | undefined, expected: AuthTokenType, now: Date): { ok: true } | { ok: false; code: "INVALID" | "EXPIRED" | "USED" } {
  if (!row || row.type !== expected) return { ok: false, code: "INVALID" };
  if (row.usedAt) return { ok: false, code: "USED" };
  if (now.getTime() >= row.expiresAt.getTime()) return { ok: false, code: "EXPIRED" };
  return { ok: true };
}

/** JWT must carry `tv`; a session is valid only if it equals User.tokenVersion in the database (bump = revoke all sessions). */
export const isSessionCurrent = (jwtTokenVersion: unknown, dbTokenVersion: number) =>
  typeof jwtTokenVersion === "number" && Number.isInteger(jwtTokenVersion) && jwtTokenVersion === dbTokenVersion;

/** bcrypt only uses the first 72 BYTES. Tamil letters are 3 bytes each, so 25 Tamil characters already exceed it and would be silently truncated. */
export function checkPassword(pw: unknown): { ok: true } | { ok: false; code: "TOO_SHORT" | "TOO_LONG_BYTES" | "NOT_TEXT" } {
  if (typeof pw !== "string") return { ok: false, code: "NOT_TEXT" };
  if ([...pw].length < 8) return { ok: false, code: "TOO_SHORT" };
  if (new TextEncoder().encode(pw).length > 72) return { ok: false, code: "TOO_LONG_BYTES" };
  return { ok: true };
}
