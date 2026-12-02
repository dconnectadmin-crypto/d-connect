"use client";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { api } from "@/lib/api";
import { LangSwitch } from "./LangSwitch";
import { useLang } from "./useLang";

export function Shell({ title, children }: { title: string; children: ReactNode }) {
  const router = useRouter();
  const { t } = useLang();
  const logout = async () => { await api("/api/auth/logout", { method: "POST" }); router.replace("/login"); };
  return (
    <div className="mx-auto min-h-screen max-w-3xl p-4">
      <header className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-navy p-4 text-white">
        <h1 className="text-lg font-bold">D-CONNECT · {title}</h1>
        <div className="flex items-center gap-2">
          <LangSwitch />
          <button type="button" onClick={logout} className="min-h-[44px] rounded-xl bg-white/15 px-4 text-sm font-semibold">{t("logout")}</button>
        </div>
      </header>
      {children}
    </div>
  );
}
export const card = "rounded-2xl border border-line bg-card p-4 shadow-sm";
export const input = "min-h-[44px] w-full rounded-xl border border-line bg-surface px-3 text-text";
export const primaryBtn = "min-h-[44px] rounded-xl bg-primary px-5 text-sm font-semibold text-white disabled:opacity-50";
export const ghostBtn = "min-h-[44px] rounded-xl border border-line bg-surface px-4 text-sm font-semibold text-text disabled:opacity-50";
