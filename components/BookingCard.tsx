"use client";
import type { ReactNode } from "react";
import type { BookingDTO } from "@/lib/types";
import type { Key } from "@/lib/i18n";
import { card } from "./Shell";
import { useLang } from "./useLang";

export function BookingCard({ b, who, children }: { b: BookingDTO; who?: "rider" | "captain"; children?: ReactNode }) {
  const { t } = useLang();
  return (
    <li className={card}>
      <div className="flex items-start justify-between gap-2">
        <p className="font-semibold">{b.pickup} → {b.destination}</p>
        <span className="rounded-full bg-ice px-3 py-1 text-xs font-semibold text-deep">{t(`st_${b.status}` as Key)}</span>
      </div>
      <p className="mt-1 text-sm text-muted">{b.category} · {b.type === "ROUND_TRIP" ? t("roundTrip") : t("oneWay")} · {b.distanceKm} km · {t("total")} ₹{b.total.toFixed(2)}</p>
      {who === "captain" && <p className="text-sm text-muted">{t("rider")}: {b.riderName}</p>}
      {who !== "captain" && b.captainName && <p className="text-sm text-muted">{t("captain")}: {b.captainName}</p>}
      {children && <div className="mt-3 flex flex-wrap gap-2">{children}</div>}
    </li>
  );
}
