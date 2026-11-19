"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { api } from "@/lib/api";
import { LangSwitch } from "@/components/LangSwitch";
import { useLang } from "@/components/useLang";
import { card, input, primaryBtn } from "@/components/Shell";

export default function RegisterPage() {
  const router = useRouter();
  const { t } = useLang();
  const [f, setF] = useState({ name: "", email: "", password: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setError("");
    const r = await api("/api/auth/register", { method: "POST", body: JSON.stringify(f) });
    if (!r.ok) { setError(r.status === 0 ? t("networkError") : r.error); setBusy(false); return; }
    router.replace("/rider");
  }
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-4 p-4">
      <div className="flex items-center justify-between"><h1 className="text-2xl font-bold text-deep">D-CONNECT</h1><LangSwitch /></div>
      <form onSubmit={submit} className={`${card} flex flex-col gap-3`}>
        <label className="text-sm font-semibold">{t("name")}<input className={input} required minLength={2} value={f.name} onChange={e => setF({ ...f, name: e.target.value })} /></label>
        <label className="text-sm font-semibold">{t("email")}<input className={input} type="email" autoComplete="email" required value={f.email} onChange={e => setF({ ...f, email: e.target.value })} /></label>
        <label className="text-sm font-semibold">{t("password")}<input className={input} type="password" autoComplete="new-password" required minLength={8} value={f.password} onChange={e => setF({ ...f, password: e.target.value })} /></label>
        {error && <p role="alert" className="text-sm font-semibold text-danger">{error}</p>}
        <button className={primaryBtn} disabled={busy}>{busy ? t("registering") : t("register")}</button>
      </form>
      <Link href="/login" className="text-center text-sm font-semibold text-primary underline">{t("haveAccount")}</Link>
    </main>
  );
}
