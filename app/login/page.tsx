"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { api } from "@/lib/api";
import { safeNext } from "@/lib/safeNext";
import { Butterfly } from "@/components/Butterfly";
import { LangSwitch } from "@/components/LangSwitch";
import { useLang } from "@/components/useLang";
import { card, input, primaryBtn } from "@/components/Shell";

export default function LoginPage() {
  const router = useRouter();
  const { t } = useLang();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [flying, setFlying] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;                       // repeated taps cannot send duplicate requests
    setBusy(true); setError("");
    const r = await api<{ home: string }>("/api/auth/login", { method: "POST", body: JSON.stringify({ email, password }) });
    if (!r.ok) {                            // failed login: clear error, NO success animation
      setError(r.status === 429 ? t("tooMany") : r.status === 0 ? t("networkError") : t("loginFailed"));
      setBusy(false); return;
    }
    const target = safeNext(new URLSearchParams(window.location.search).get("next"), r.data.home);
    setFlying(true);                        // only now, after the server confirmed the sign-in
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    setTimeout(() => router.replace(target), reduced ? 0 : 900);
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-4 p-4">
      <Butterfly show={flying} />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/dconnect-logo.svg" alt="D-CONNECT" width={96} height={96} className="mx-auto rounded-2xl" />
      <div className="flex items-center justify-between"><h1 className="text-2xl font-bold text-deep">D-CONNECT</h1><LangSwitch /></div>
      <form onSubmit={submit} className={`${card} flex flex-col gap-3`}>
        <label className="text-sm font-semibold">{t("email")}<input className={input} type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} /></label>
        <label className="text-sm font-semibold">{t("password")}<input className={input} type="password" autoComplete="current-password" required value={password} onChange={e => setPassword(e.target.value)} /></label>
        {error && <p role="alert" className="text-sm font-semibold text-danger">{error}</p>}
        <button className={primaryBtn} disabled={busy}>{busy ? t("signingIn") : t("signIn")}</button>
      </form>
      <Link href="/register" className="text-center text-sm font-semibold text-primary underline">{t("noAccount")}</Link>
    </main>
  );
}
