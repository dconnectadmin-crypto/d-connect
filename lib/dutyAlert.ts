// Decides WHEN the new-duty alert may ring. Pure logic: no audio, no network. Sound is never required to accept a duty.
export type AlertState = { seen: Set<string>; baselined: boolean };
export type AlertCtx = { online: boolean; hasActiveDuty: boolean };
export const MAX_RINGS = 3;              // never endless
export const RING_INTERVAL_MS = 4000;

export const newAlertState = (): AlertState => ({ seen: new Set(), baselined: false });

/**
 * Returns the ids of genuinely NEW open duties. The first call only records what is already open (opening the app or
 * refreshing a screen never rings). An id is returned at most once. Offline or on an active duty => nothing rings.
 */
export function detectNewOffers(state: AlertState, openIds: string[], ctx: AlertCtx): string[] {
  const first = !state.baselined;
  state.baselined = true;
  const fresh = openIds.filter(id => !state.seen.has(id));
  for (const id of openIds) state.seen.add(id);
  const now = new Set(openIds);
  for (const id of [...state.seen]) if (!now.has(id)) state.seen.delete(id);   // bound memory; accepted/cancelled/expired ids drop out
  if (first || !ctx.online || ctx.hasActiveDuty) return [];
  return fresh;
}

/** Stop ringing once the offer is accepted/cancelled/expired (no longer open), the captain goes offline/busy, or the ring limit is reached. */
export function shouldContinueRing(ringsSoFar: number, ringingIds: string[], openIds: string[], ctx: AlertCtx): boolean {
  if (ringsSoFar >= MAX_RINGS || !ctx.online || ctx.hasActiveDuty) return false;
  const open = new Set(openIds);
  return ringingIds.some(id => open.has(id));
}
