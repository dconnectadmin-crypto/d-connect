// Pure authorization decisions. The route must first verify the Firebase ID token with the Admin SDK and pass the DECODED token here.
// Never decide roles from request bodies, localStorage or unverified JWT contents.
export type Decoded = { uid?: unknown; role?: unknown; phone_number?: unknown } | null | undefined;
export type AuthDecision = { status: 200 } | { status: 401; code: "UNAUTHENTICATED" } | { status: 403; code: "FORBIDDEN" };

/** 401 = no valid identity; 403 = valid identity without the ADMIN custom claim. */
export function authorizeAdmin(decoded: Decoded): AuthDecision {
  if (!decoded || typeof decoded.uid !== "string" || !decoded.uid) return { status: 401, code: "UNAUTHENTICATED" };
  return decoded.role === "ADMIN" ? { status: 200 } : { status: 403, code: "FORBIDDEN" };
}

// ---- Phone identity: the TRUSTED phone is the one in the verified Firebase token, never the one typed in a form. ----
export const normalizeIndianPhone = (raw: string): string | null => {
  const d = raw.replace(/[\s()-]/g, "");
  if (/^\+91[6-9]\d{9}$/.test(d)) return d;
  if (/^91[6-9]\d{9}$/.test(d)) return `+${d}`;
  if (/^[6-9]\d{9}$/.test(d)) return `+91${d}`;
  return null;
};
export type PhoneCheck = { ok: true; phone: string } | { ok: false; code: "PHONE_UNVERIFIED" | "PHONE_MISMATCH" | "PHONE_INVALID" };
export function checkPhone(claimed: string, decoded: Decoded): PhoneCheck {
  const trusted = decoded && typeof decoded.phone_number === "string" ? normalizeIndianPhone(decoded.phone_number) : null;
  if (!trusted) return { ok: false, code: "PHONE_UNVERIFIED" };
  const c = typeof claimed === "string" ? normalizeIndianPhone(claimed) : null;
  if (!c) return { ok: false, code: "PHONE_INVALID" };
  return c === trusted ? { ok: true, phone: trusted } : { ok: false, code: "PHONE_MISMATCH" };
}

// ---- First-admin bootstrap: allowed only while NO admin exists, and only with a server-held secret. ----
const constantTimeEqual = (a: string, b: string) => { let r = a.length ^ b.length; for (let i = 0; i < Math.max(a.length, b.length); i++) r |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0); return r === 0; };
export function canBootstrapAdmin(i: { existingAdminCount: number; providedSecret: unknown; expectedSecret: string | undefined; callerUid: unknown }): boolean {
  if (i.existingAdminCount !== 0) return false;
  if (typeof i.callerUid !== "string" || !i.callerUid) return false;
  if (!i.expectedSecret || i.expectedSecret.length < 24) return false;           // unset/weak secret = bootstrap disabled
  return typeof i.providedSecret === "string" && constantTimeEqual(i.providedSecret, i.expectedSecret);
}
