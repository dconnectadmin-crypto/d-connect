"use client";
import { useCallback, useState, type FormEvent } from "react";
import { api } from "@/lib/api";
import { mapsPointUrl } from "@/lib/maps";
import type { BookingDTO, LocationDTO, UserDTO } from "@/lib/types";
import { usePolling } from "@/lib/usePolling";
import { BookingCard } from "@/components/BookingCard";
import { Shell, card, input, primaryBtn, ghostBtn } from "@/components/Shell";
import { useLang } from "@/components/useLang";

type Tab = "bookings" | "users" | "live";

export default function AdminPage() {
  const { t } = useLang();
  const [tab, setTab] = useState<Tab>("bookings");
  const [bookings, setBookings] = useState<BookingDTO[] | null>(null);
  const [users, setUsers] = useState<UserDTO[] | null>(null);
  const [live, setLive] = useState<LocationDTO[] | null>(null);
  const [msg, setMsg] = useState("");
  const [nu, setNu] = useState({ name: "", email: "", password: "", role: "CAPTAIN" });

  const load = useCallback(async () => {
    if (tab === "bookings") { const r = await api<BookingDTO[]>("/api/bookings"); if (r.ok) setBookings(r.data); }
    if (tab === "users") { const r = await api<UserDTO[]>("/api/admin/users"); if (r.ok) setUsers(r.data); }
    if (tab === "live") { const r = await api<LocationDTO[]>("/api/location"); if (r.ok) setLive(r.data); }
  }, [tab]);
  usePolling(load, 10000);

  async function cancel(id: string) { const r = await api(`/api/bookings/${id}`, { method: "PATCH", body: JSON.stringify({ action: "cancel" }) }); setMsg(r.ok ? "" : r.error); void load(); }
  async function toggle(u: UserDTO) { const r = await api(`/api/admin/users/${u.id}`, { method: "PATCH", body: JSON.stringify({ active: !u.active }) }); setMsg(r.ok ? "" : r.error); void load(); }
  async function create(e: FormEvent) {
    e.preventDefault();
    const r = await api("/api/admin/users", { method: "POST", body: JSON.stringify(nu) });
    setMsg(r.ok ? t("created") : r.error);
    if (r.ok) setNu({ ...nu, name: "", email: "", password: "" });
    void load();
  }
  const tabBtn = (k: Tab, label: string) => <button type="button" aria-pressed={tab === k} onClick={() => setTab(k)} className={`min-h-[44px] rounded-xl px-4 text-sm font-semibold ${tab === k ? "bg-primary text-white" : "bg-surface text-text border border-line"}`}>{label}</button>;

  return (
    <Shell title="Admin">
      <div className="mb-4 flex flex-wrap gap-2">{tabBtn("bookings", t("bookings"))}{tabBtn("users", t("users"))}{tabBtn("live", t("liveCaptains"))}</div>
      {msg && <p role="alert" className="mb-3 text-sm font-semibold text-danger">{msg}</p>}
      {tab === "bookings" && (bookings === null ? <p>{t("loading")}</p> : bookings.length === 0 ? <p className="text-muted">{t("noBookings")}</p> :
        <ul className="flex flex-col gap-3">{bookings.map(b => <BookingCard key={b.id} b={b}>{(b.status === "REQUESTED" || b.status === "ACCEPTED") && <button type="button" className={ghostBtn} onClick={() => cancel(b.id)}>{t("cancel")}</button>}</BookingCard>)}</ul>)}
      {tab === "users" && (
        <div className="flex flex-col gap-4">
          <form onSubmit={create} className={`${card} flex flex-col gap-3`}>
            <h2 className="text-lg font-bold">{t("createUser")}</h2>
            <input aria-label={t("name")} placeholder={t("name")} className={input} required minLength={2} value={nu.name} onChange={e => setNu({ ...nu, name: e.target.value })} />
            <input aria-label={t("email")} placeholder={t("email")} className={input} type="email" required value={nu.email} onChange={e => setNu({ ...nu, email: e.target.value })} />
            <input aria-label={t("password")} placeholder={t("password")} className={input} type="password" required minLength={8} autoComplete="new-password" value={nu.password} onChange={e => setNu({ ...nu, password: e.target.value })} />
            <select aria-label={t("role")} className={input} value={nu.role} onChange={e => setNu({ ...nu, role: e.target.value })}><option>CAPTAIN</option><option>RIDER</option><option>ADMIN</option></select>
            <button className={primaryBtn}>{t("createUser")}</button>
          </form>
          {users === null ? <p>{t("loading")}</p> : <ul className="flex flex-col gap-2">{users.map(u => (
            <li key={u.id} className={`${card} flex items-center justify-between gap-2`}>
              <div><p className="font-semibold">{u.name} <span className="text-xs text-muted">({u.role})</span></p><p className="text-sm text-muted">{u.email} · {u.active ? t("active") : t("disabled")}</p></div>
              <button type="button" className={ghostBtn} onClick={() => toggle(u)}>{u.active ? t("disable") : t("enable")}</button>
            </li>))}</ul>}
        </div>
      )}
      {tab === "live" && (live === null ? <p>{t("loading")}</p> : live.length === 0 ? <p className="text-muted">{t("noCaptains")}</p> :
        <ul className="flex flex-col gap-2">{live.map(c => (
          <li key={c.captainId} className={`${card} text-sm`}><b>{c.name}</b> · {c.stale ? t("stale") : t("live")} · {t("lastUpdate")}: {new Date(c.updatedAt).toLocaleTimeString()}
            {mapsPointUrl(c.lat, c.lng) && <> · <a className="font-semibold text-primary underline" href={mapsPointUrl(c.lat, c.lng)!} target="_blank" rel="noopener noreferrer">{t("openMaps")}</a></>}</li>))}</ul>)}
    </Shell>
  );
}
