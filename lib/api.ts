export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: string; status: number };
type NetworkNavigator = Navigator & { connection?: { effectiveType?: string; saveData?: boolean } };
function requestTimeoutMs(): number {
  if (typeof navigator === "undefined") return 15_000;
  const connection = (navigator as NetworkNavigator).connection;
  if (connection?.effectiveType === "slow-2g" || connection?.effectiveType === "2g") return 35_000;
  if (connection?.effectiveType === "3g" || connection?.saveData) return 25_000;
  return 15_000;
}
export async function api<T>(url: string, init?: RequestInit): Promise<ApiResult<T>> {
  const controller = new AbortController();
  const externalSignal = init?.signal;
  const abortFromCaller = () => controller.abort(externalSignal?.reason);
  if (externalSignal?.aborted) abortFromCaller();
  else externalSignal?.addEventListener("abort", abortFromCaller, { once: true });
  const timeout = setTimeout(() => controller.abort(new Error("Request timed out")), requestTimeoutMs());
  try {
    const r = await fetch(url, { ...init, signal: controller.signal, headers: { "content-type": "application/json", ...init?.headers } });
    const d = (await r.json().catch(() => ({}))) as { error?: string };
    if (r.status === 401 && typeof window !== "undefined" && !url.startsWith("/api/auth/")) {
      window.location.href = `/login?next=${encodeURIComponent(window.location.pathname)}`;
    }
    return r.ok ? { ok: true, data: d as T } : { ok: false, error: d.error ?? `Request failed (${r.status})`, status: r.status };
  } catch (error) {
    const timedOut = controller.signal.aborted && !externalSignal?.aborted;
    const message = timedOut ? "Network is slow or unavailable. Please retry when the connection returns." : "Network error. Check your connection.";
    return { ok: false, error: message, status: 0 };
  } finally {
    clearTimeout(timeout);
    externalSignal?.removeEventListener("abort", abortFromCaller);
  }
}
