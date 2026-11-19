"use client";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api } from "@/lib/api";
import { quote, CATEGORIES, type Category } from "@/lib/fare";
import { mapsPointUrl } from "@/lib/maps";
import type { BookingDTO, LocationDTO } from "@/lib/types";
import { usePolling } from "@/lib/usePolling";
import { BookingCard } from "@/components/BookingCard";
import { Shell, card, input, primaryBtn, ghostBtn } from "@/components/Shell";
import { useLang } from "@/components/useLang";

export default function RiderPage() {
  const { t } = useLang();
  const [list, setList] = useState<BookingDTO[] | null>(null);
  const [loc, setLoc] = useState<LocationDTO | null>(null);
  const [f, setF] = useState({ pickup: "", destination: "", type: "ONE_WAY" as "ONE_WAY" | "ROUND_TRIP", category: "Sedan" as Category, distanceKm: "", returnAt: "" });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  const load = useCallback(async () => { const r = await api<BookingDTO[]>("/api/bookings"); if (r.ok) setList(r.data); }, []);
  usePolling(load, 8000);
  const active = list?.find(b => b.status === "ACCEPTED");
  const pollLoc = useCallback(async () => {
    if (!active) { setLoc(null); return; }
    const r = await api<LocationDTO[]>("/api/location");
    setLoc(r.ok ? (r.data.find(l => l.captainId === active.captainId) ?? null) : null);
  }, [active]);
  usePolling(pollLoc, 8000, !!active);
  useEffect(() => { if (!active) setLoc(null); }, [active]);

  const km = Number(f.distanceKm);
  const est = km >= 0.5 ? quote(km, f.category, f.type === "ROUND_TRIP") : null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setMsg("");
    const body = { pickup: f.pickup, destination: f.destination, type: f.type, category: f.category,
      ...(f.distanceKm ? { distanceKm: km } : {}), ...(f.type === "ROUND_TRIP" && f.returnAt ? { returnAt: new Date(f.returnAt).toISOString() } : {}) };
    const r = await api("/api/bookings", { method: "POST", body: JSON.stringify(body) });
    setBusy(false);
    if (!r.ok) { setMsg(r.status === 0 ? t("networkError") : r.error); return; }
    setF({ ...f, pickup: "", destination: "", distanceKm: "", returnAt: "" });
    void load();
  }
  async function cancel(id: string) {
    const r = await api(`/api/bookings/${id}`, { method: "PATCH", body: JSON.stringify({ action: "cancel" }) });
    if (!r.ok) setMsg(r.error);
    void load();
  }

  return (
    <Shell title={t("rider")}>
      <form onSubmit={submit} className={`${card} mb-4 flex flex-col gap-3`}>
        <h2 className="text-lg font-bold">{t("bookRide")}</h2>
        <label className="text-sm font-semibold">{t("pickup")}<input className={input} required minLength={3} value={f.pickup} onChange={e => setF({ ...f, pickup: e.target.value })} /></label>
        <label className="text-sm font-semibold">{t("destination")}<input className={input} required minLength={3} value={f.destination} onChange={e => setF({ ...f, destination: e.target.value })} /></label>
        <div className="grid grid-cols-2 gap-3">
          <label className="text-sm font-semibold">{t("tripType")}
            <select className={input} value={f.type} onChange={e => setF({ ...f, type: e.target.value as typeof f.type })}><option value="ONE_WAY">{t("oneWay")}</option><option value="ROUND_TRIP">{t("roundTrip")}</option></select></label>
          <label className="text-sm font-semibold">{t("category")}
            <select className={input} value={f.category} onChange={e => setF({ ...f, category: e.target.value as Category })}>{Object.keys(CATEGORIES).map(c => <option key={c}>{c}</option>)}</select></label>
        </div>
        <label className="text-sm font-semibold">{t("distanceKm")}<input className={input} inputMode="decimal" type="number" min="0.5" max="2000" step="0.1" value={f.distanceKm} onChange={e => setF({ ...f, distanceKm: e.target.value })} /></label>
        {f.type === "ROUND_TRIP" && <label className="text-sm font-semibold">{t("returnAt")}<input className={input} type="datetime-local" required value={f.returnAt} onChange={e => setF({ ...f, returnAt: e.target.value })} /></label>}
        {est && <p className="rounded-xl bg-ice p-3 text-sm text-deep">{t("estimate")}: <b>₹{est.total.toFixed(2)}</b></p>}
        {msg && <p role="alert" className="text-sm font-semibold text-danger">{msg}</p>}
        <button className={primaryBtn} disabled={busy}>{busy ? t("booking") : t("book")}</button>
      </form>
      {loc && (
        <div className={`${card} mb-4 text-sm`}>
          <b>{t("captainLocation")}</b> · {loc.stale ? t("stale") : t("live")} · {t("lastUpdate")}: {new Date(loc.updatedAt).toLocaleTimeString()}
          {mapsPointUrl(loc.lat, loc.lng) && <> · <a className="font-semibold text-primary underline" href={mapsPointUrl(loc.lat, loc.lng)!} target="_blank" rel="noopener noreferrer">{t("openMaps")}</a></>}
        </div>
      )}
      <h2 className="mb-2 text-lg font-bold">{t("myBookings")}</h2>
      {list === null ? <p>{t("loading")}</p> : list.length === 0 ? <p className="text-muted">{t("noBookings")}</p> : (
        <ul className="flex flex-col gap-3">
          {list.map(b => <BookingCard key={b.id} b={b}>{b.status === "REQUESTED" && <button type="button" className={ghostBtn} onClick={() => cancel(b.id)}>{t("cancel")}</button>}</BookingCard>)}
        </ul>
      )}
    </Shell>
  );
}
