"use client";
import { useLang } from "./useLang";

export function LangSwitch() {
  const { lang, setLang, t } = useLang();
  const btn = (l: "en" | "ta", label: string) => (
    <button type="button" onClick={() => setLang(l)} aria-pressed={lang === l}
      className={`min-h-[44px] px-4 text-sm font-semibold ${lang === l ? "bg-primary text-white" : "bg-surface text-text"}`}>{label}</button>
  );
  return (
    <div role="group" aria-label={t("language")} className="inline-flex overflow-hidden rounded-xl border border-line">
      {btn("en", "English")}{btn("ta", "தமிழ்")}
    </div>
  );
}
