"use client";
import type { ReactNode } from "react";
import type { BookingDTO } from "@/lib/types";
import type { Key } from "@/lib/i18n";
import { card } from "./Shell";
import { useLang } from "./useLang";

export function BookingCard({ b, who, children }: { b: BookingDTO; who?: "rider" | "captain"; children?: ReactNode }) {
  const { t } = useLang();
  return (
    <li className={`${card} captain-booking-card`}>
      <div className="captain-booking-top"><span className="captain-booking-type">{b.type === "ROUND_TRIP" ? t("roundTrip") : t("oneWay")} · {b.category}</span><span className="captain-booking-state">{t(`flow_${b.flowState}` as Key)}</span></div>
      <div className="captain-booking-route"><span className="captain-route-origin"/><div><strong>{b.pickup}</strong><span className="captain-route-connector"/><strong>{b.destination}</strong></div></div>
      <div className="captain-booking-meta"><span>↗ {b.distanceKm} km</span><span>₹{b.total.toFixed(0)}</span><span>{b.mode === "SCHEDULED" ? "Scheduled" : "On demand"}</span></div>
      {who === "captain" && <p className="captain-booking-rider">Rider <strong>{b.riderName}</strong></p>}
      {who !== "captain" && b.captainName && <p className="text-sm text-muted">{t("captain")}: {b.captainName}</p>}
      {children && <div className="captain-booking-actions">{children}</div>}
    </li>
  );
}
