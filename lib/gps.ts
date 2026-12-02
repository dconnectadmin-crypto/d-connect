// GPS freshness/accuracy rules and distance (pure). `recordedAt` MUST be the SERVER receive time, never a client clock.
// Old cached coordinates are never treated as live.
export type GpsState = "LIVE" | "STALE" | "OFFLINE" | "UNKNOWN";
export type GpsSample = { lat: number; lng: number; accuracyM: number; recordedAt: Date };
export type GpsConfig = { liveMs: number; offlineMs: number; maxAccuracyM: number; maxFutureSkewMs: number };
export const DEFAULT_GPS: GpsConfig = { liveMs: 30_000, offlineMs: 5 * 60_000, maxAccuracyM: 100, maxFutureSkewMs: 30_000 };  // thresholds are proposals; tune with real data
export type GpsStatus = { state: GpsState; reason: "OK" | "NO_SAMPLE" | "INVALID" | "POOR_ACCURACY" | "OLD" | "VERY_OLD" | "FUTURE_TIMESTAMP"; ageMs: number | null };

export const isValidLatLng = (lat: number, lng: number) => Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0);

export function classifyGps(s: GpsSample | null | undefined, now: Date, cfg: GpsConfig = DEFAULT_GPS): GpsStatus {
  if (!s) return { state: "UNKNOWN", reason: "NO_SAMPLE", ageMs: null };
  const t = s.recordedAt instanceof Date ? s.recordedAt.getTime() : NaN;
  if (!isValidLatLng(s.lat, s.lng) || !Number.isFinite(s.accuracyM) || s.accuracyM < 0 || !Number.isFinite(t)) return { state: "UNKNOWN", reason: "INVALID", ageMs: null };
  const age = now.getTime() - t;
  if (age < -cfg.maxFutureSkewMs) return { state: "UNKNOWN", reason: "FUTURE_TIMESTAMP", ageMs: age };
  if (age > cfg.offlineMs) return { state: "OFFLINE", reason: "VERY_OLD", ageMs: age };
  if (age > cfg.liveMs) return { state: "STALE", reason: "OLD", ageMs: age };
  if (s.accuracyM > cfg.maxAccuracyM) return { state: "STALE", reason: "POOR_ACCURACY", ageMs: age };
  return { state: "LIVE", reason: "OK", ageMs: Math.max(age, 0) };
}
/** Only LIVE GPS may receive new duty offers or accept a duty. */
export const mayReceiveOffer = (s: GpsSample | null | undefined, now: Date, cfg: GpsConfig = DEFAULT_GPS) => classifyGps(s, now, cfg).state === "LIVE";

export function haversineKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371.0088, rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
/** Straight-line distance only (NOT a route or ETA). Drops captains without LIVE GPS; stable order. */
export function rankByStraightLine<T extends { id: string; gps: GpsSample | null }>(cands: T[], pickup: { lat: number; lng: number }, now: Date, maxKm = 25, cfg: GpsConfig = DEFAULT_GPS) {
  return cands
    .filter(c => mayReceiveOffer(c.gps, now, cfg))
    .map(c => ({ ...c, km: haversineKm(c.gps!, pickup) }))
    .filter(c => c.km <= maxKm)
    .sort((x, y) => x.km - y.km || x.id.localeCompare(y.id));
}
