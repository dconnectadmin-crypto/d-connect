// Driver identity-document handling helpers (no storage/DB here).
// Policy: store only the LAST 4 Aadhaar digits (+ verified flag) in normal tables; keep images in private, access-controlled
// storage (never a public URL, never in Postgres rows), and never pass any of this to the AI module.
const D = [[0,1,2,3,4,5,6,7,8,9],[1,2,3,4,0,6,7,8,9,5],[2,3,4,0,1,7,8,9,5,6],[3,4,0,1,2,8,9,5,6,7],[4,0,1,2,3,9,5,6,7,8],[5,9,8,7,6,0,4,3,2,1],[6,5,9,8,7,1,0,4,3,2],[7,6,5,9,8,2,1,0,4,3],[8,7,6,5,9,3,2,1,0,4],[9,8,7,6,5,4,3,2,1,0]];
const P = [[0,1,2,3,4,5,6,7,8,9],[1,5,7,6,2,8,3,0,9,4],[5,8,0,3,7,9,6,1,4,2],[8,9,1,6,0,4,3,5,2,7],[9,4,5,3,1,2,6,8,7,0],[4,2,8,6,5,7,3,9,0,1],[2,7,9,3,8,0,6,4,1,5],[7,0,4,6,9,1,3,2,5,8]];
const INV = [0,4,3,2,1,5,6,7,8,9];
const digitsOf = (s: string) => s.split("").reverse().map(Number);

export const normalizeAadhaar = (s: string) => s.replace(/[\s-]/g, "");
export function isValidAadhaar(input: string): boolean {
  const n = normalizeAadhaar(input);
  if (!/^[2-9]\d{11}$/.test(n)) return false;          // 12 digits, cannot start with 0 or 1
  let c = 0; digitsOf(n).forEach((d, i) => { c = D[c]![P[i % 8]![d]!]!; });
  return c === 0;                                       // Verhoeff checksum
}
export const aadhaarLast4 = (s: string) => normalizeAadhaar(s).slice(-4);
export const maskAadhaar = (s: string) => `XXXX XXXX ${aadhaarLast4(s)}`;
/** Test/support helper: check digit that makes `body` a valid Verhoeff number. */
export function verhoeffCheckDigit(body: string): number {
  let c = 0; digitsOf(body).forEach((d, i) => { c = D[c]![P[(i + 1) % 8]![d]!]!; });
  return INV[c]!;
}

// ---- Upload checks. Never trust the client's content-type: inspect the first bytes. ----
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
export type DocKind = "image/jpeg" | "image/png" | "application/pdf";
export function sniffType(b: Uint8Array): DocKind | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length >= 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((v, i) => b[i] === v)) return "image/png";
  if (b.length >= 5 && String.fromCharCode(...b.slice(0, 5)) === "%PDF-") return "application/pdf";
  return null;
}
/** selfie must be an image; licence/Aadhaar may also be a PDF. */
export function checkUpload(bytes: Uint8Array, purpose: "selfie" | "licence" | "aadhaar"): { ok: true; type: DocKind } | { ok: false; error: "EMPTY" | "TOO_LARGE" | "BAD_TYPE" } {
  if (bytes.length === 0) return { ok: false, error: "EMPTY" };
  if (bytes.length > MAX_UPLOAD_BYTES) return { ok: false, error: "TOO_LARGE" };
  const t = sniffType(bytes);
  if (!t || (purpose === "selfie" && t === "application/pdf")) return { ok: false, error: "BAD_TYPE" };
  return { ok: true, type: t };
}
