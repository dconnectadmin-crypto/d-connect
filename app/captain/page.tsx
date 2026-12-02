"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { mapsDirectionsUrl } from "@/lib/maps";
import type { BookingDTO } from "@/lib/types";
import { usePolling } from "@/lib/usePolling";
import { newAlertState, detectNewOffers, shouldContinueRing, RING_INTERVAL_MS } from "@/lib/dutyAlert";
import { readSoundPref, writeSoundPref } from "@/lib/soundPref";
import { unlockAudio, playDutyTone } from "@/lib/tone";
import { BookingCard } from "@/components/BookingCard";
import { Shell, card, primaryBtn, ghostBtn } from "@/components/Shell";
import { useLang } from "@/components/useLang";

type Gps = "off" | "waiting" | "denied" | "unavailable";
const tripSteps = [
  { id: "ACCEPTED", label: "Accepted" }, { id: "ARRIVING", label: "On the way" },
  { id: "ARRIVED", label: "Arrived" }, { id: "WAITING", label: "Waiting" },
  { id: "IN_PROGRESS", label: "In trip" }, { id: "RETURNING", label: "Return" },
  { id: "COMPLETED", label: "Completed" },
] as const;

function Metric({ value, label, icon }: { value: string | number; label: string; icon: string }) {
  return <div className="captain-metric"><span className="captain-metric-icon">{icon}</span><strong>{value}</strong><span>{label}</span></div>;
}

export default function CaptainPage() {
  const { t } = useLang();
  const [list, setList] = useState<BookingDTO[] | null>(null);
  const [online, setOnline] = useState(false);
  const [onlineStarting, setOnlineStarting] = useState(false);
  const [gps, setGps] = useState<Gps>("off");
  const [msg, setMsg] = useState("");
  const [pickupOtp, setPickupOtp] = useState("");
  const [cancelReason, setCancelReason] = useState("PERSONAL_OR_FAMILY_EMERGENCY");
  const [soundOn, setSoundOn] = useState(true);
  const [alertIds, setAlertIds] = useState<string[]>([]);
  const watchId = useRef<number | null>(null);
  const lastSent = useRef(0);
  const sending = useRef(false);
  const onlineRef = useRef(false), soundRef = useRef(true), activeRef = useRef(false), openRef = useRef<string[]>([]);
  const alertState = useRef(newAlertState());
  const ringTimer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => { const on = readSoundPref(localStorage); setSoundOn(on); soundRef.current = on; }, []);
  useEffect(() => { onlineRef.current = online; }, [online]);

  const stopRing = useCallback(() => { if (ringTimer.current) { clearInterval(ringTimer.current); ringTimer.current = null; } }, []);
  const startRing = useCallback((ids: string[]) => {
    if (!soundRef.current) return;
    stopRing(); playDutyTone(); let rings = 1;
    ringTimer.current = setInterval(() => {
      if (!shouldContinueRing(rings, ids, openRef.current, { online: onlineRef.current, hasActiveDuty: activeRef.current })) { stopRing(); return; }
      playDutyTone(); rings++;
    }, RING_INTERVAL_MS);
  }, [stopRing]);

  const load = useCallback(async (signal: AbortSignal) => {
    const r = await api<BookingDTO[]>("/api/bookings", { signal });
    if (!r.ok) return;
    setList(r.data);
    const open = r.data.filter(b => b.status === "REQUESTED").map(b => b.id);
    activeRef.current = r.data.some(b => b.status === "ACCEPTED"); openRef.current = open;
    const fresh = detectNewOffers(alertState.current, open, { online: onlineRef.current, hasActiveDuty: activeRef.current });
    if (fresh.length) { setAlertIds(fresh); startRing(fresh); }
    if (!open.length || !onlineRef.current || activeRef.current) stopRing();
  }, [startRing, stopRing]);
  usePolling(load, 8000);
  useEffect(() => () => { stopRing(); if (watchId.current !== null) navigator.geolocation.clearWatch(watchId.current); }, [stopRing]);

  function toggleSound() {
    const next = !soundOn; setSoundOn(next); soundRef.current = next; writeSoundPref(next, localStorage);
    if (next) unlockAudio(); else stopRing();
  }
  async function send(p: GeolocationPosition) {
    if (sending.current || Date.now() - lastSent.current < 5000) return;
    sending.current = true;
    const h = p.coords.heading;
    const r = await api("/api/location", { method: "POST", body: JSON.stringify({ lat: p.coords.latitude, lng: p.coords.longitude, heading: h !== null && Number.isFinite(h) ? h : null, accuracyM: p.coords.accuracy }) });
    sending.current = false;
    if (r.ok) { lastSent.current = Date.now(); setGps("off"); setMsg(""); }
    else setMsg(r.status === 0 ? t("networkError") : r.error);
  }
  async function goOnline() {
    setMsg(""); unlockAudio();
    if (!("geolocation" in navigator)) { setGps("unavailable"); return; }
    setGps("waiting"); setOnlineStarting(true);
    const started = await api("/api/location/online", { method: "POST" });
    setOnlineStarting(false);
    if (!started.ok) { setGps("off"); setMsg(started.error); return; }
    setOnline(true); onlineRef.current = true;
    watchId.current = navigator.geolocation.watchPosition(send, e => {
      const nextGps: Gps = e.code === e.PERMISSION_DENIED ? "denied" : "unavailable";
      if (watchId.current !== null) { navigator.geolocation.clearWatch(watchId.current); watchId.current = null; }
      void api("/api/location/online", { method: "DELETE" }).then(() => {
        setOnline(false); onlineRef.current = false; setGps(nextGps);
        setMsg("GPS is unavailable. Enable location access and try again.");
      });
    }, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
  }
  async function goOffline() {
    stopRing(); if (watchId.current !== null) { navigator.geolocation.clearWatch(watchId.current); watchId.current = null; }
    await api("/api/location/online", { method: "DELETE" });
    setOnline(false); onlineRef.current = false; setGps("off"); setOnlineStarting(false);
  }
  async function act(id: string, action: "accept" | "complete" | "cancel" | "decline" | "startArriving" | "arrive" | "startWaiting" | "startTrip" | "startReturn" | "release") {
    if (action === "accept") stopRing();
    const body = action === "startTrip" ? { action, otp: pickupOtp } : action === "cancel" ? { action, reason: cancelReason } : { action };
    const r = await api(`/api/bookings/${id}`, { method: "PATCH", body: JSON.stringify(body) });
    setMsg(r.ok ? "" : r.error); if (r.ok && action === "startTrip") setPickupOtp(""); void load(new AbortController().signal);
  }

  const active = list?.find(b => b.status === "ACCEPTED");
  const open = list?.filter(b => b.status === "REQUESTED") ?? [];
  const showBanner = online && !active && open.some(b => alertIds.includes(b.id));
  const stepIndex = active ? tripSteps.findIndex(s => s.id === active.flowState) : -1;
  const completedCount = list?.filter(b => b.flowState === "COMPLETED").length ?? 0;

  return (
    <Shell title={t("captain")}>
      <section className="captain-welcome mb-4">
        <div className="captain-welcome-top"><div><p className="captain-eyebrow">CAPTAIN COMMAND CENTER</p><h2>Your day, in control.</h2><p className="captain-subtitle">Stay available. Every good trip starts here.</p></div><div className={`captain-status-pill ${online ? "is-online" : "is-offline"}`}><span />{online ? t("online") : t("offline")}</div></div>
        <div className="captain-welcome-bottom"><div className="captain-live-indicator"><span className={online ? "pulse" : ""} />{online ? "You are visible for nearby offers" : "You are currently hidden from dispatch"}</div>
          {online ? <button type="button" className="captain-toggle-btn is-offline-btn" onClick={goOffline}>{t("goOffline")} <span>↗</span></button> : <button type="button" className="captain-toggle-btn" onClick={goOnline} disabled={onlineStarting}>{onlineStarting ? "Connecting…" : gps === "waiting" ? "Waiting for GPS…" : t("goOnline")} <span>→</span></button>}
        </div>
        {gps === "waiting" && !online && <p className="captain-gps-note">Finding a precise GPS signal… keep this screen open.</p>}
        {gps === "denied" && <p role="alert" className="captain-gps-error">Location permission denied. Enable location access in your browser settings.</p>}
        {gps === "unavailable" && <p role="alert" className="captain-gps-error">Location is unavailable. Check GPS and try again.</p>}
      </section>

      <div className="captain-metrics mb-4"><Metric value={open.length} label="Live offers" icon="↗"/><Metric value={active ? "01" : "00"} label="Active duty" icon="◉"/><Metric value={completedCount} label="Completed" icon="✓"/></div>

      <section className={`${card} captain-preferences mb-4`}>
        <div className="captain-pref-copy"><span className="captain-pref-icon">♫</span><div><p className="font-bold">Offer notifications</p><p className="text-xs text-muted">Sound alert when a new duty arrives</p></div></div>
        <button type="button" role="switch" aria-checked={soundOn} aria-label={t("notifSound")} onClick={toggleSound} className={`captain-sound-switch ${soundOn ? "enabled" : ""}`}><span />{soundOn ? t("soundOn") : t("soundOff")}</button>
      </section>

      {showBanner && <div role="status" className="captain-new-offer mb-4"><span className="captain-new-offer-icon">✦</span><div><strong>New duty offer received</strong><p>Open the offer below and respond before it expires.</p></div></div>}
      {msg && <p role="alert" className="captain-message mb-4">{msg}</p>}

      {active && <section className="mb-5"><div className="captain-section-heading"><div><p className="captain-eyebrow">CURRENT ASSIGNMENT</p><h2>{t("activeDuty")}</h2></div><span className="captain-active-tag"><i /> LIVE</span></div>
        <div className="captain-active-panel"><div className="captain-active-top"><div><span className="captain-trip-label">{active.type === "ROUND_TRIP" ? t("roundTrip") : t("oneWay")} · {active.category}</span><h3>{active.pickup}</h3><div className="captain-route-line"><span /> <span /> <span /></div><h3>{active.destination}</h3></div><div className="captain-fare"><span>TRIP VALUE</span><strong>₹{active.total.toFixed(0)}</strong><small>{active.distanceKm} km</small></div></div>
          <div className="captain-trip-progress"><div className="captain-progress-head"><span>Trip progress</span><strong>{Math.max(0, stepIndex + 1)} / {tripSteps.length}</strong></div><div className="captain-progress-track">{tripSteps.map((s, i) => <span key={s.id} className={i <= stepIndex ? "done" : ""} />)}</div><div className="captain-progress-labels"><span>{tripSteps[Math.max(0, stepIndex)]?.label ?? "Accepted"}</span><span>{tripSteps[tripSteps.length - 1].label}</span></div></div>
          <div className="captain-rider-row"><span className="captain-avatar">{active.riderName.slice(0,1).toUpperCase()}</span><div><small>RIDER</small><strong>{active.riderName}</strong></div><a className="captain-map-link" href={mapsDirectionsUrl(active.pickup, active.destination)} target="_blank" rel="noopener noreferrer">↗ Navigate</a></div>
          <div className="captain-action-area">
            {active.flowState === "ACCEPTED" && <><button type="button" className={`${primaryBtn} captain-main-action`} onClick={() => act(active.id, "startArriving")}>Start heading to pickup <span>→</span></button><button type="button" className={ghostBtn} onClick={() => act(active.id, "release")}>Request reassignment</button></>}
            {active.flowState === "ARRIVING" && <><button type="button" className={`${primaryBtn} captain-main-action`} onClick={() => act(active.id, "arrive")}>I have arrived <span>✓</span></button><button type="button" className={ghostBtn} onClick={() => act(active.id, "release")}>Request reassignment</button></>}
            {(["ARRIVED", "WAITING"] as string[]).includes(active.flowState) && <div className="captain-otp-box"><div><span className="captain-eyebrow">SECURE PICKUP</span><h4>Verify Rider OTP</h4><p>Ask the Rider for the 4-digit pickup code.</p></div><label className="captain-otp-label"><span>4-DIGIT CODE</span><input aria-label="Pickup OTP" autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]*" maxLength={4} value={pickupOtp} onChange={event => setPickupOtp(event.target.value.replace(/\D/g, "").slice(0,4))} placeholder="••••" /></label>{active.flowState === "ARRIVED" && <button type="button" className={ghostBtn} onClick={() => act(active.id, "startWaiting")}>Start waiting</button>}<button type="button" className={`${primaryBtn} captain-main-action`} disabled={pickupOtp.length !== 4} onClick={() => act(active.id, "startTrip")}>Verify OTP & start trip <span>→</span></button></div>}
            {active.flowState === "IN_PROGRESS" && active.type === "ROUND_TRIP" && <button type="button" className={`${primaryBtn} captain-main-action`} onClick={() => act(active.id, "startReturn")}>Start return journey <span>→</span></button>}
            {((active.flowState === "IN_PROGRESS" && active.type === "ONE_WAY") || active.flowState === "RETURNING") && <button type="button" className={`${primaryBtn} captain-main-action`} onClick={() => act(active.id, "complete")}>Complete trip <span>✓</span></button>}
            {active.flowState === "ACCEPTED" && <div className="captain-cancel-row"><select aria-label="Cancellation reason" value={cancelReason} onChange={event => setCancelReason(event.target.value)}><option value="PERSONAL_OR_FAMILY_EMERGENCY">Personal or family emergency</option><option value="HEALTH_OR_MEDICAL_ISSUE">Health or medical issue</option><option value="UNABLE_TO_REACH_PICKUP_OR_DELAY">Unable to reach pickup or delay</option></select><button type="button" className={ghostBtn} onClick={() => act(active.id, "cancel")}>Cancel duty</button></div>}
          </div>
        </div>
      </section>}

      <section className="mb-5"><div className="captain-section-heading"><div><p className="captain-eyebrow">DISPATCH FEED</p><h2>{t("openDuties")}</h2></div><span className="captain-count-pill">{open.length} {open.length === 1 ? "offer" : "offers"}</span></div>
        {!online && <div className="captain-offline-hint"><span>⌁</span><p><strong>Go online to receive duties</strong><br/>Your location is shared only while you are online.</p></div>}
        {list === null ? <div className="captain-empty"><span className="captain-loader"/><p>{t("loading")}</p></div> : open.length === 0 ? <div className="captain-empty"><span className="captain-empty-icon">⌁</span><strong>No new offers right now</strong><p>Keep your status online. We’ll refresh the dispatch feed automatically.</p></div> : <ul className="captain-offer-list">{open.map(b => <BookingCard key={b.id} b={b} who="captain"><button type="button" className={`${primaryBtn} captain-offer-accept`} disabled={!online || !!active || b.flowState !== "OFFERED"} onClick={() => act(b.id, "accept")}>{b.flowState === "OFFERED" ? "Accept duty →" : b.flowState === "DISPATCHING" ? "Finding a Captain…" : "Offer pending"}</button><button type="button" className={ghostBtn} disabled={!online || !!active || b.flowState !== "OFFERED"} onClick={() => act(b.id, "decline")}>Decline</button></BookingCard>)}</ul>}
      </section>
      <p className="captain-footer-note">D.CONNECT · Captain experience <span>•</span> Keep your location accurate for safer dispatch.</p>
    </Shell>
  );
}
