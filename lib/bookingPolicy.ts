export const MAX_SCHEDULE_DAYS = 7;
export const STANDARD_BUFFER_MS = 2 * 60 * 60_000;
export const LONG_TRIP_BUFFER_MS = 8 * 60 * 60_000;
export const LONG_TRIP_DISTANCE_KM = 35;

export type BookingInterval = { start: Date; end: Date; distanceKm: number };

export function validateScheduledAt(value: Date, now: Date): boolean {
  const delta = value.getTime() - now.getTime();
  return Number.isFinite(delta) && delta >= 0 && delta <= MAX_SCHEDULE_DAYS * 24 * 60 * 60_000;
}

export function bufferForDistance(distanceKm: number): number {
  return distanceKm >= LONG_TRIP_DISTANCE_KM ? LONG_TRIP_BUFFER_MS : STANDARD_BUFFER_MS;
}

/** Intervals conflict when their occupied windows overlap after applying the larger trip buffer. */
export function intervalsConflict(candidate: BookingInterval, existing: BookingInterval): boolean {
  const buffer = Math.max(bufferForDistance(candidate.distanceKm), bufferForDistance(existing.distanceKm));
  const candidateStart = candidate.start.getTime() - buffer;
  const candidateEnd = candidate.end.getTime() + buffer;
  return candidateStart < existing.end.getTime() && candidateEnd > existing.start.getTime();
}

