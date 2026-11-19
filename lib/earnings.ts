// Driver earnings come ONLY from COMPLETED duties' stored driverAmountPaise (the amount the owner set).
// No commission, tax or bonus is applied: none was specified. Never trust totals sent by the client.
export type EarningRow = { status: string; driverAmountPaise: number; completedAt?: Date | null };
export type EarningsSummary = { completedCount: number; totalPaise: number; inProgressPaise: number };

export function summarizeEarnings(rows: EarningRow[]): EarningsSummary {
  let completedCount = 0, totalPaise = 0, inProgressPaise = 0;
  for (const r of rows) {
    if (!Number.isSafeInteger(r.driverAmountPaise) || r.driverAmountPaise < 0) throw new Error("INVALID_AMOUNT");
    if (r.status === "COMPLETED") { completedCount++; totalPaise += r.driverAmountPaise; }
    else if (["ACCEPTED", "ARRIVED", "PICKUP_CONFIRMED"].includes(r.status)) inProgressPaise += r.driverAmountPaise;
  }
  return { completedCount, totalPaise, inProgressPaise };
}
export const formatRupees = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN", { minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
