import { haversineKm, isValidLatLng } from "./gps";

export const DISPATCH_RADII_KM = [10, 20, 35] as const;
export const MAX_GPS_AGE_MS = 3 * 60_000;
export const MAX_GPS_ACCURACY_M = 100;

export type DispatchCandidate = {
  id: string;
  active: boolean;
  approved: boolean;
  online: boolean;
  penaltyLocked: boolean;
  serviceAreas: readonly string[];
  gps: { lat: number; lng: number; accuracyM: number; recordedAt: Date } | null;
  declined: boolean;
  locked: boolean;
  hasActiveDuty: boolean;
};
export type Pickup = { lat: number; lng: number; area: string };
export type RankedCandidate = DispatchCandidate & { distanceKm: number };

const normalize = (value: string): string => value.normalize("NFC").trim().replace(/\s+/g, " ").toLocaleLowerCase("en-IN");

export function hasFreshAccurateGps(candidate: DispatchCandidate, now: Date): boolean {
  const gps = candidate.gps;
  if (!gps || !isValidLatLng(gps.lat, gps.lng) || !Number.isFinite(gps.accuracyM)) return false;
  const age = now.getTime() - gps.recordedAt.getTime();
  return Number.isFinite(age) && age >= 0 && age <= MAX_GPS_AGE_MS && gps.accuracyM >= 0 && gps.accuracyM <= MAX_GPS_ACCURACY_M;
}

export function rankDispatchCandidates(candidates: readonly DispatchCandidate[], pickup: Pickup, now: Date): RankedCandidate[] {
  if (!isValidLatLng(pickup.lat, pickup.lng)) return [];
  const area = normalize(pickup.area);
  return candidates
    .filter((candidate) => candidate.active && candidate.approved && candidate.online && !candidate.penaltyLocked)
    .filter((candidate) => !candidate.declined && !candidate.locked && !candidate.hasActiveDuty)
    .filter((candidate) => candidate.serviceAreas.some((serviceArea) => normalize(serviceArea) === area))
    .filter((candidate) => hasFreshAccurateGps(candidate, now))
    .map((candidate) => ({ ...candidate, distanceKm: haversineKm(candidate.gps!, pickup) }))
    .sort((left, right) => left.distanceKm - right.distanceKm || left.id.localeCompare(right.id));
}

/** Returns one progressive ring at a time; caller must await its offer window before advancing. */
export function progressiveDispatchTiers(ranked: readonly RankedCandidate[]): RankedCandidate[][] {
  const assigned = new Set<string>();
  return DISPATCH_RADII_KM.map((radius) => {
    const tier = ranked.filter((candidate) => candidate.distanceKm <= radius && !assigned.has(candidate.id));
    for (const candidate of tier) assigned.add(candidate.id);
    return tier;
  });
}

