import { z } from "zod";
import { RIDER_CANCELLATION_REASONS, CAPTAIN_CANCELLATION_REASONS } from "./cancellation";
export const email = z.string().trim().toLowerCase().email().max(254);
export const password = z.string().min(8, "Password must be at least 8 characters").max(72);
export const loginInput = z.object({ email, password: z.string().min(1).max(72) });
export const registerInput = z.object({ name: z.string().trim().min(2).max(80), email, password });
export const adminCreateUser = registerInput.extend({ role: z.enum(["RIDER", "CAPTAIN", "ADMIN"]) });
export const bookingInput = z.object({
  pickup: z.string().trim().min(3).max(200),
  destination: z.string().trim().min(3).max(200),
  pickupArea: z.string().trim().min(2).max(100),
  type: z.enum(["ONE_WAY", "ROUND_TRIP"]),
  returnAt: z.string().datetime().nullable().optional(),
  category: z.enum(["Mini", "Sedan", "SUV"]),
  distanceKm: z.number().min(0.5).max(2000).optional(),
  waitHours: z.number().min(0).max(48).default(0),
  mode: z.enum(["NOW", "SCHEDULED"]).default("NOW"),
  scheduledAt: z.string().datetime().optional(),
  pickupLat: z.number().min(-90).max(90).optional(),
  pickupLng: z.number().min(-180).max(180).optional(),
  pickupAccuracyM: z.number().min(0).max(10000).optional(),
}).superRefine((value, ctx) => {
  if (value.mode === "SCHEDULED" && !value.scheduledAt) ctx.addIssue({ code: "custom", path: ["scheduledAt"], message: "Choose a scheduled pickup time." });
  const coordinateCount = [value.pickupLat, value.pickupLng, value.pickupAccuracyM].filter((item) => item !== undefined).length;
  if (coordinateCount !== 3) ctx.addIssue({ code: "custom", path: ["pickupLat"], message: "Pickup GPS is required. Enable location permission and try again." });
  if (value.pickupAccuracyM !== undefined && value.pickupAccuracyM > 100) ctx.addIssue({ code: "custom", path: ["pickupAccuracyM"], message: "Pickup GPS accuracy must be 100 metres or better." });
});
export const bookingAction = z.object({
  action: z.enum(["accept", "decline", "startArriving", "arrive", "startWaiting", "startTrip", "startReturn", "complete", "adminComplete", "reassign", "release", "cancel"]),
  reason: z.union([z.enum(RIDER_CANCELLATION_REASONS), z.enum(CAPTAIN_CANCELLATION_REASONS)]).optional(),
  otp: z.string().regex(/^\d{4}$/).optional(),
});
export const locationInput = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  heading: z.number().min(0).max(360).nullable().optional(),
  accuracyM: z.number().finite().min(0).max(100),
});
export const firstError = (e: z.ZodError) => e.issues[0]?.message ?? "Invalid input";
