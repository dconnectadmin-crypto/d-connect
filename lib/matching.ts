// Pure, deterministic driver-approval and duty-eligibility rules (no DB, no AI, no network).
// The API route must still apply these inside a DB transaction; see notes in README-STEP1.md.
export type Approval = "PENDING" | "APPROVED" | "REJECTED";
export type Availability = "OFFLINE" | "AVAILABLE" | "BUSY";

export type DriverCandidate = {
  id: string;
  active: boolean;              // account not disabled by admin
  approval: Approval;
  availability: Availability;
  vehicleCategory: string;      // must be "CAR"
  serviceAreas: string[];       // areas the driver works in
  activeDutyCount: number;      // duties currently ACCEPTED / in progress
};
export type DutyRequest = { id: string; vehicleCategory: string; pickupArea: string };

export type Reason = "ACCOUNT_DISABLED" | "NOT_APPROVED" | "NOT_AVAILABLE" | "NOT_CAR" | "DUTY_NOT_CAR" | "AREA_MISMATCH" | "HAS_ACTIVE_DUTY";

export const normalizeArea = (s: string) => s.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();

/** Every reason this driver cannot receive this duty ([] = eligible). */
export function ineligibleReasons(d: DriverCandidate, duty: DutyRequest): Reason[] {
  const r: Reason[] = [];
  if (!d.active) r.push("ACCOUNT_DISABLED");
  if (d.approval !== "APPROVED") r.push("NOT_APPROVED");
  if (d.availability !== "AVAILABLE") r.push("NOT_AVAILABLE");
  if (duty.vehicleCategory !== "CAR") r.push("DUTY_NOT_CAR");
  if (d.vehicleCategory !== "CAR") r.push("NOT_CAR");
  const area = normalizeArea(duty.pickupArea);
  if (!area || !d.serviceAreas.some(a => normalizeArea(a) === area)) r.push("AREA_MISMATCH");
  if (d.activeDutyCount > 0) r.push("HAS_ACTIVE_DUTY");
  return r;
}
export const isEligible = (d: DriverCandidate, duty: DutyRequest) => ineligibleReasons(d, duty).length === 0;

/** Eligible drivers in a stable order (by id). No distances or ETAs are invented. */
export const eligibleDrivers = (drivers: DriverCandidate[], duty: DutyRequest) =>
  drivers.filter(d => isEligible(d, duty)).sort((a, b) => a.id.localeCompare(b.id));

// Admin approval workflow (proposed rules; adjust if your business differs).
const APPROVAL: Record<Approval, Approval[]> = { PENDING: ["APPROVED", "REJECTED"], APPROVED: ["REJECTED"], REJECTED: ["PENDING"] };
export const canChangeApproval = (from: Approval, to: Approval) => APPROVAL[from].includes(to);
