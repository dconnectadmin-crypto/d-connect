export const RIDER_CANCELLATION_REASONS = [
  "PLAN_CHANGED_OR_DELAY",
  "BOOKED_BY_MISTAKE_OR_WRONG_LOCATION",
  "PERSONAL_OR_FAMILY_EMERGENCY",
] as const;
export const CAPTAIN_CANCELLATION_REASONS = [
  "PERSONAL_OR_FAMILY_EMERGENCY",
  "HEALTH_OR_MEDICAL_ISSUE",
  "UNABLE_TO_REACH_PICKUP_OR_DELAY",
] as const;
export type RiderCancellationReason = (typeof RIDER_CANCELLATION_REASONS)[number];
export type CaptainCancellationReason = (typeof CAPTAIN_CANCELLATION_REASONS)[number];
export const isRiderCancellationReason = (value: unknown): value is RiderCancellationReason =>
  typeof value === "string" && (RIDER_CANCELLATION_REASONS as readonly string[]).includes(value);
export const isCaptainCancellationReason = (value: unknown): value is CaptainCancellationReason =>
  typeof value === "string" && (CAPTAIN_CANCELLATION_REASONS as readonly string[]).includes(value);
