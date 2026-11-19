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

export default function CaptainPage() {
  const { t } = useLang();
  const [list, setList] = useState<BookingDTO[] | null>(null);
  const [online, setOnline] = useState(false);
  const [gps, setGps] = useState<Gps>("off");
  const [msg, setMsg] = useState("");
  const [soundOn, setSoundOn] = useState(true);
  const [alertIds, setAlertIds] = useState<string[]>([]);
  const watchId = useRef<number | null>(null);
  const lastSent = useRef(0);
  const sending = useRef(false);
  // Latest values for the polling/ring callbacks (refs avoid stale closures).
  const onlineRef = useRef(false), soundRef = useRef(true), activeRef = useRef(false), openRef = useRef<string[]>([]);
  const alertState = useRef(newAlertState());
  const ringTimer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => { const on = readSoundPref(localStorage); setSoundOn(on); soundRef.current = on; }, []);
  useEffect(() => { onlineRef.current = online; }, [online]);

  const stopRing = useCallback(() => { if (ringTimer.current) { clearInterval(ringTimer.current); ringTimer.current = null; } }, []);
  const startRing = useCallback((ids: string[]) => {
    if (!soundRef.current) return;                       // sound OFF: the visual banner still appears
    stopRing();
    playDutyTone();
    let rings = 1;
    ringTimer.current = setInterval(() => {
      if (!shouldContinueRing(rings, ids, openRef.current, { online: onlineRef.current, hasActiveDuty: activeRef.current })) { stopRing(); return; }
      playDutyTone(); rings++;
    }, RING_INTERVAL_MS);
  }, [stopRing]);

  const load = useCallback(async () => {
    const r = await api<BookingDTO[]>("/api/bookings");
    if (!r.ok) return;
    setList(r.data);
    const open = r.data.filter(b => b.status === "REQUESTED").map(b => b.id);
    activeRef.current = r.data.some(b => b.status === "ACCEPTED");
    openRef.current = open;
    const fresh = detectNewOffers(alertState.current, open, { online: onlineRef.current, hasActiveDuty: activeRef.current });
    if (fresh.length) { setAlertIds(fresh); startRing(fresh); }
    if (!open.length || !onlineRef.current || activeRef.current) stopRing();
  }, [startRing, stopRing]);
  usePolling(load, 8000);
  useEffect(() => () => { stopRing(); if (watchId.current !== null) navigator.geolocation.clearWatch(watchId.current); }, [stopRing]);

  function toggleSound() {
    const next = !soundOn;
    setSoundOn(next); soundRef.current = next; writeSoundPref(next, localStorage);
    if (next) unlockAudio(); else stopRing();
  }
  async function send(p: GeolocationPosition) {
    if (sending.current || Date.now() - lastSent.current < 5000) return;
    sending.current = true;
    const h = p.coords.heading;
    const r = await api("/api/location", { method: "POST", body: JSON.stringify({ lat: p.coords.latitude, lng: p.coords.longitude, heading: h !== null && Number.isFinite(h) ? h : null }) });
    sending.current = false;
    if (r.ok) { lastSent.current = Date.now(); setOnline(true); onlineRef.current = true; setMsg(""); } else setMsg(r.status === 0 ? t("networkError") : r.error);
  }
  function goOnline() {
    setMsg("");
    unlockAudio();                                      // a tap is required before the browser allows sound
    if (!("geolocation" in navigator)) { setGps("unavailable"); return; }
    setGps("waiting");
    watchId.current = navigator.geolocation.watchPosition(send, e => setGps(e.code === e.PERMISSION_DENIED ? "denied" : "unavailable"),
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 });
  }
  async function goOffline() {
    stopRing();
    if (watchId.current !== null) { navigator.geolocation.clearWatch(watchId.current); watchId.current = null; }
    await api("/api/location", { method: "DELETE" });
    setOnline(false); onlineRef.current = false; setGps("off");
  }
  async function act(id: string, action: "accept" | "complete") {
    if (action === "accept") stopRing();                // stop immediately; the server still decides who wins
    const r = await api(`/api/bookings/${id}`, { method: "PATCH", body: JSON.stringify({ action }) });
    setMsg(r.ok ? "" : r.error);
    void load();
  }

  const active = list?.find(b => b.status === "ACCEPTED");
  const open = list?.filter(b => b.status === "REQUESTED") ?? [];
  const showBanner = online && !active && open.some(b => alertIds.includes(b.id));
  return (
    <Shell title={t("captain")}>
      <div className={`${card} mb-4 flex flex-col gap-3`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-bold">{online ? t("online") : t("offline")}</p>
            {gps === "waiting" && !online && <p className="text-sm text-muted">{t("gpsWaiting")}</p>}
            {gps === "denied" && <p role="alert" className="text-sm font-semibold text-danger">{t("gpsDenied")}</p>}
            {gps === "unavailable" && <p role="alert" className="text-sm font-semibold text-danger">{t("gpsUnavailable")}</p>}
          </div>
          {online || gps === "waiting" ? <button type="button" className={ghostBtn} onClick={goOffline}>{t("goOffline")}</button> : <button type="button" className={primaryBtn} onClick={goOnline}>{t("goOnline")}</button>}
        </div>
        <div className="flex items-center justify-between gap-3 border-t border-line pt-3">
          <div><p className="text-sm font-semibold">{t("notifSound")}</p><p className="text-xs text-muted">{t("soundNote")}</p></div>
          <button type="button" role="switch" aria-checked={soundOn} aria-label={t("notifSound")} onClick={toggleSound}
            className={`min-h-[44px] min-w-[72px] rounded-xl px-4 text-sm font-bold ${soundOn ? "bg-primary text-white" : "border border-line bg-surface text-text"}`}>{soundOn ? t("soundOn") : t("soundOff")}</button>
        </div>
      </div>
      {showBanner && <p role="status" className="mb-3 rounded-xl bg-ice p-3 text-sm font-bold text-deep">{t("newDuty")}</p>}
      {msg && <p role="alert" className="mb-3 text-sm font-semibold text-danger">{msg}</p>}
      {active && (
        <section className="mb-4"><h2 className="mb-2 text-lg font-bold">{t("activeDuty")}</h2>
          <ul><BookingCard b={active} who="captain">
            <a className={`${ghostBtn} inline-flex items-center`} href={mapsDirectionsUrl(active.pickup, active.destination)} target="_blank" rel="noopener noreferrer">{t("navigate")}</a>
            <button type="button" className={primaryBtn} onClick={() => act(active.id, "complete")}>{t("complete")}</button>
          </BookingCard></ul></section>
      )}
      <h2 className="mb-2 text-lg font-bold">{t("openDuties")}</h2>
      {!online && <p className="mb-2 text-sm text-muted">{t("goOnlineFirst")}</p>}
      {list === null ? <p>{t("loading")}</p> : open.length === 0 ? <p className="text-muted">{t("noDuties")}</p> : (
        <ul className="flex flex-col gap-3">{open.map(b => <BookingCard key={b.id} b={b} who="captain"><button type="button" className={primaryBtn} disabled={!online || !!active} onClick={() => act(b.id, "accept")}>{t("accept")}</button></BookingCard>)}</ul>
      )}
    </Shell>
  );
}
