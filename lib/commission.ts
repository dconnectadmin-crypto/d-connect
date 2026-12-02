// Fare split in integer paise (no floats in settlement). The 5% cap is enforced HERE, on the server, not in the UI.
// Free / Subscription / Commission models: only COMMISSION takes a per-trip cut; a subscription fee is billed separately.
export const MAX_COMMISSION_BPS = 500;                       // 500 basis points = 5.00% (stated policy)
export type PricingModel = { kind: "FREE" } | { kind: "SUBSCRIPTION" } | { kind: "COMMISSION"; rateBps: number };
export type FareSplit = { grossPaise: number; commissionPaise: number; captainNetPaise: number; rateBps: number };
export type Checked<T> = { ok: true; value: T } | { ok: false; code: "INVALID_MODEL" | "COMMISSION_ABOVE_CAP" | "INVALID_AMOUNT" };

export const MAX_FARE_PAISE = 10_000_000_00;                 // Rs 1 crore, a sanity ceiling

export function validateModel(m: unknown): Checked<PricingModel> {
  const x = m as { kind?: string; rateBps?: unknown } | null;
  if (!x || typeof x !== "object") return { ok: false, code: "INVALID_MODEL" };
  if (x.kind === "FREE" || x.kind === "SUBSCRIPTION") return { ok: true, value: { kind: x.kind } };
  if (x.kind === "COMMISSION") {
    const r = x.rateBps;
    if (typeof r !== "number" || !Number.isInteger(r) || r < 0) return { ok: false, code: "INVALID_MODEL" };
    if (r > MAX_COMMISSION_BPS) return { ok: false, code: "COMMISSION_ABOVE_CAP" };
    return { ok: true, value: { kind: "COMMISSION", rateBps: r } };
  }
  return { ok: false, code: "INVALID_MODEL" };
}

/** Commission is rounded DOWN to the paisa (in the captain's favour); so it can never exceed the cap. */
export function splitFare(grossPaise: unknown, model: unknown): Checked<FareSplit> {
  if (typeof grossPaise !== "number" || !Number.isSafeInteger(grossPaise) || grossPaise < 0 || grossPaise > MAX_FARE_PAISE) return { ok: false, code: "INVALID_AMOUNT" };
  const m = validateModel(model);
  if (!m.ok) return m;
  const rateBps = m.value.kind === "COMMISSION" ? m.value.rateBps : 0;
  const commissionPaise = Math.floor((grossPaise * rateBps) / 10_000);
  return { ok: true, value: { grossPaise, commissionPaise, captainNetPaise: grossPaise - commissionPaise, rateBps } };
}

/** Sum fare parts (base, distance, waiting, extras...) as non-negative integer paise. */
export function grossFromParts(parts: Record<string, unknown>): Checked<number> {
  let total = 0;
  for (const v of Object.values(parts)) {
    if (typeof v !== "number" || !Number.isSafeInteger(v) || v < 0) return { ok: false, code: "INVALID_AMOUNT" };
    total += v;
    if (total > MAX_FARE_PAISE) return { ok: false, code: "INVALID_AMOUNT" };
  }
  return { ok: true, value: total };
}
