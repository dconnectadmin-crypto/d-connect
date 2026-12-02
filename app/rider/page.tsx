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
  const [f, setF] = useState({ pickup: "", pickupArea: "", destination: "", type: "ONE_WAY" as "ONE_WAY" | "ROUND_TRIP", category: "Sedan" as Category, distanceKm: "", returnAt: "", mode: "NOW" as "NOW" | "SCHEDULED", scheduledAt: "" });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [pickupOtp, setPickupOtp] = useState<string | null>(null);
  const [cancelReason, setCancelReason] = useState("PLAN_CHANGED_OR_DELAY");

  const load = useCallback(async (signal?: AbortSignal) => {
      const fallback = signal ? null : new AbortController();
      const activeSignal = signal ?? fallback!.signal;
      const r = await api<BookingDTO[]>("/api/bookings", { signal: activeSignal });
      if (r.ok && !activeSignal.aborted) setList(r.data);
    }, []);
  usePolling(load, 8000);
  const active = list?.find(b => b.status === "ACCEPTED");
  const pollLoc = useCallback(async (signal: AbortSignal) => {
    if (!active) { setLoc(null); return; }
    const r = await api<LocationDTO[]>("/api/location", { signal });
    setLoc(r.ok ? (r.data.find(l => l.captainId === active.captainId) ?? null) : null);
  }, [active]);
  usePolling(pollLoc, 8000, !!active);
  const activeId = active?.id;
    const activeFlowState = active?.flowState;
    useEffect(() => {
      if (!activeId || !activeFlowState || !(["ACCEPTED", "ARRIVING", "ARRIVED", "WAITING"] as string[]).includes(activeFlowState)) { setPickupOtp(null); return; }
      let cancelled = false;
      void api<{ otp: string }>(`/api/bookings/${activeId}/otp`).then((result) => { if (!cancelled) setPickupOtp(result.ok ? result.data.otp : null); });
      return () => { cancelled = true; };
    }, [activeId, activeFlowState]);

  const km = Number(f.distanceKm);
  const est = km >= 0.5 ? quote(km, f.category, f.type === "ROUND_TRIP") : null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setMsg("");
    if (!navigator.geolocation) { setBusy(false); setMsg("GPS is required to submit a booking."); return; }
    let pickupGps: { lat: number; lng: number; accuracyM: number };
    try {
      pickupGps = await new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(
        (position) => resolve({ lat: position.coords.latitude, lng: position.coords.longitude, accuracyM: position.coords.accuracy }),
        () => reject(new Error("Enable location permission and try again.")),
        { enableHighAccuracy: true, maximumAge: 60_000, timeout: 12_000 },
      ));
    } catch (error) { setBusy(false); setMsg(error instanceof Error ? error.message : "Pickup GPS unavailable."); return; }
    if (pickupGps.accuracyM > 100) { setBusy(false); setMsg("Pickup GPS accuracy must be 100 metres or better."); return; }
    const body = { pickup: f.pickup, pickupArea: f.pickupArea, destination: f.destination, type: f.type, category: f.category,
      pickupLat: pickupGps.lat, pickupLng: pickupGps.lng, pickupAccuracyM: pickupGps.accuracyM, mode: f.mode,
      ...(f.mode === "SCHEDULED" && f.scheduledAt ? { scheduledAt: new Date(f.scheduledAt).toISOString() } : {}),
      ...(f.distanceKm ? { distanceKm: km } : {}), ...(f.type === "ROUND_TRIP" && f.returnAt ? { returnAt: new Date(f.returnAt).toISOString() } : {}) };
    const idempotencyKey = crypto.randomUUID();
    const r = await api("/api/bookings", { method: "POST", headers: { "Idempotency-Key": idempotencyKey }, body: JSON.stringify(body) });
    setBusy(false);
    if (!r.ok) { setMsg(r.status === 0 ? t("networkError") : r.error); return; }
    setF({ ...f, pickup: "", pickupArea: "", destination: "", distanceKm: "", returnAt: "", scheduledAt: "" });
    const ac = new AbortController(); void load(ac.signal);
  }
  async function cancel(id: string) {
    const r = await api(`/api/bookings/${id}`, { method: "PATCH", body: JSON.stringify({ action: "cancel", reason: cancelReason }) });
    if (!r.ok) setMsg(r.error);
    const ac = new AbortController(); void load(ac.signal);
  }

  return (
    <Shell title={t("rider")}>
      <form onSubmit={submit} className={`${card} mb-4 flex flex-col gap-3`}>
        <h2 className="text-lg font-bold">{t("bookRide")}</h2>
        <label className="text-sm font-semibold">{t("pickup")}<input className={input} required minLength={3} value={f.pickup} onChange={e => setF({ ...f, pickup: e.target.value })} /></label>
        <label className="text-sm font-semibold">Pickup service area<input className={input} required minLength={2} value={f.pickupArea} onChange={e => setF({ ...f, pickupArea: e.target.value })} placeholder="e.g. Pudukkottai" /></label>
        <label className="text-sm font-semibold">{t("destination")}<input className={input} required minLength={3} value={f.destination} onChange={e => setF({ ...f, destination: e.target.value })} /></label>
        <label className="text-sm font-semibold">Booking time<select className={input} value={f.mode} onChange={e => setF({ ...f, mode: e.target.value as typeof f.mode })}><option value="NOW">Now</option><option value="SCHEDULED">Schedule within 7 days</option></select></label>
        {f.mode === "SCHEDULED" && <label className="text-sm font-semibold">Scheduled pickup<input className={input} type="datetime-local" required value={f.scheduledAt} onChange={e => setF({ ...f, scheduledAt: e.target.value })} /></label>}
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
      {active && pickupOtp && (["ACCEPTED", "ARRIVING", "ARRIVED", "WAITING"] as string[]).includes(active.flowState) && <div className={`${card} mb-4 text-sm`}><b>Pickup OTP:</b> <span className="text-xl font-bold tracking-widest">{pickupOtp}</span><p className="text-xs text-muted">Share this 4-digit code with your Captain at pickup. It expires after 10 minutes.</p></div>}
      {loc && (
        <div className={`${card} mb-4 text-sm`}>
          <b>{t("captainLocation")}</b> · {loc.stale ? t("stale") : t("live")} · {t("lastUpdate")}: {new Date(loc.updatedAt).toLocaleTimeString()}
          {mapsPointUrl(loc.lat, loc.lng) && <> · <a className="font-semibold text-primary underline" href={mapsPointUrl(loc.lat, loc.lng)!} target="_blank" rel="noopener noreferrer">{t("openMaps")}</a></>}
        </div>
      )}
      <h2 className="mb-2 text-lg font-bold">{t("myBookings")}</h2>
      {list === null ? <p>{t("loading")}</p> : list.length === 0 ? <p className="text-muted">{t("noBookings")}</p> : (
        <ul className="flex flex-col gap-3">
          {list.map(b => <BookingCard key={b.id} b={b}>{(["REQUESTED", "DISPATCHING", "OFFERED", "ACCEPTED", "ARRIVING"] as string[]).includes(b.flowState) && <><select aria-label="Cancellation reason" className={input} value={cancelReason} onChange={(e) => setCancelReason(e.target.value)}><option value="PLAN_CHANGED_OR_DELAY">Plan changed or delay</option><option value="BOOKED_BY_MISTAKE_OR_WRONG_LOCATION">Booked by mistake or wrong location</option><option value="PERSONAL_OR_FAMILY_EMERGENCY">Personal or family emergency</option></select><button type="button" className={ghostBtn} onClick={() => cancel(b.id)}>{t("cancel")}</button></>}</BookingCard>)}
        </ul>
      )}
    </Shell>
  );
}
