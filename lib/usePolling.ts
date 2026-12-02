"use client";
import { useEffect, useRef } from "react";

/**
 * Runs one request at a time while the page is visible. Each request receives
 * an AbortSignal; hiding the tab or unmounting the page cancels the in-flight
 * request instead of allowing stale network work to accumulate.
 */
export function usePolling(fn: (signal: AbortSignal) => void | Promise<void>, ms: number, enabled = true) {
  const ref = useRef(fn);
  useEffect(() => { ref.current = fn; });
  useEffect(() => {
    if (!enabled) return;
    let disposed = false;
    let running = false;
    let controller: AbortController | null = null;

    const run = () => {
      if (disposed || running || document.visibilityState !== "visible") return;
      running = true;
      controller = new AbortController();
      void Promise.resolve().then(() => ref.current(controller!.signal)).catch(() => undefined).finally(() => {
        running = false;
        controller = null;
      });
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") run();
      else controller?.abort(new Error("Page hidden"));
    };
    const onOnline = () => run();

    run();
    const id = setInterval(run, ms);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("online", onOnline);
    return () => {
      disposed = true;
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("online", onOnline);
      controller?.abort(new Error("Polling stopped"));
    };
  }, [ms, enabled]);
}
