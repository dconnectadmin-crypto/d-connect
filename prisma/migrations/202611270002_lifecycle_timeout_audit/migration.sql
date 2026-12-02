-- Additive lifecycle expansion. Existing Booking.status remains for API compatibility.
ALTER TYPE "BookingStatus" ADD VALUE IF NOT EXISTS 'EXPIRED';

CREATE TYPE "BookingFlowState" AS ENUM (
  'REQUESTED', 'DISPATCHING', 'OFFERED', 'ACCEPTED', 'ARRIVING', 'ARRIVED',
  'WAITING', 'IN_PROGRESS', 'RETURNING', 'COMPLETED', 'CANCELLED', 'EXPIRED'
);

ALTER TABLE "Booking"
  ADD COLUMN "flowState" "BookingFlowState" NOT NULL DEFAULT 'REQUESTED',
  ADD COLUMN "arrivedAt" TIMESTAMP(3),
  ADD COLUMN "tripStartedAt" TIMESTAMP(3),
  ADD COLUMN "returnStartedAt" TIMESTAMP(3),
  ADD COLUMN "expiredAt" TIMESTAMP(3),
  ADD COLUMN "dispatchExpiresAt" TIMESTAMP(3);

UPDATE "Booking" SET "flowState" = CASE "status"
  WHEN 'ACCEPTED' THEN 'ACCEPTED'::"BookingFlowState"
  WHEN 'COMPLETED' THEN 'COMPLETED'::"BookingFlowState"
  WHEN 'CANCELLED' THEN 'CANCELLED'::"BookingFlowState"
  ELSE 'REQUESTED'::"BookingFlowState"
END;

CREATE TABLE "BookingAuditLog" (
  "id" TEXT NOT NULL,
  "bookingId" TEXT NOT NULL,
  "actorId" TEXT,
  "actorRole" TEXT NOT NULL,
  "event" TEXT NOT NULL,
  "fromState" "BookingFlowState",
  "toState" "BookingFlowState" NOT NULL,
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BookingAuditLog_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "Booking_status_dispatchExpiresAt_idx" ON "Booking"("status", "dispatchExpiresAt");
CREATE INDEX "Booking_flowState_createdAt_idx" ON "Booking"("flowState", "createdAt");
CREATE INDEX "BookingAuditLog_bookingId_createdAt_idx" ON "BookingAuditLog"("bookingId", "createdAt");
CREATE INDEX "BookingAuditLog_actorId_createdAt_idx" ON "BookingAuditLog"("actorId", "createdAt");
ALTER TABLE "BookingAuditLog" ADD CONSTRAINT "BookingAuditLog_bookingId_fkey"
  FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;
