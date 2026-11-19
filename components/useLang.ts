"use client";
import { useCallback, useEffect, useState } from "react";
import { LANG_KEY, isLang, tr, type Key, type Lang } from "@/lib/i18n";

// The choice is a UI preference only (localStorage); it never affects authentication or data, and switching it never reloads the page.
export function useLang() {
  const [lang, setLangState] = useState<Lang>("en");
  useEffect(() => {
    const read = () => { try { const v = localStorage.getItem(LANG_KEY); if (isLang(v)) setLangState(v); } catch { /* storage blocked: keep default */ } };
    read();
    window.addEventListener("dc-lang", read);
    return () => window.removeEventListener("dc-lang", read);
  }, []);
  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    try { localStorage.setItem(LANG_KEY, l); } catch { /* ignore */ }
    window.dispatchEvent(new Event("dc-lang"));
    document.documentElement.lang = l;
  }, []);
  const t = useCallback((k: Key) => tr(lang, k), [lang]);
  return { lang, setLang, t };
}
