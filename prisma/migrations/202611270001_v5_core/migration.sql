CREATE TYPE "BookingMode" AS ENUM ('NOW', 'SCHEDULED');
CREATE TYPE "CaptainApprovalStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');
CREATE TYPE "DispatchOfferStatus" AS ENUM ('OFFERED', 'ACCEPTED', 'DECLINED', 'EXPIRED', 'WITHDRAWN');
CREATE TYPE "CancellationReason" AS ENUM (
  'PLAN_CHANGED_OR_DELAY',
  'BOOKED_BY_MISTAKE_OR_WRONG_LOCATION',
  'PERSONAL_OR_FAMILY_EMERGENCY',
  'HEALTH_OR_MEDICAL_ISSUE',
  'UNABLE_TO_REACH_PICKUP_OR_DELAY'
);

ALTER TABLE "Booking"
  ADD COLUMN "mode" "BookingMode" NOT NULL DEFAULT 'NOW',
  ADD COLUMN "pickupArea" TEXT,
  ADD COLUMN "dispatchRadiusKm" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "scheduledAt" TIMESTAMP(3),
  ADD COLUMN "expectedDurationMinutes" INTEGER NOT NULL DEFAULT 60,
  ADD COLUMN "pickupLat" DOUBLE PRECISION,
  ADD COLUMN "pickupLng" DOUBLE PRECISION,
  ADD COLUMN "pickupAccuracyM" DOUBLE PRECISION,
  ADD COLUMN "pickupOtpHash" TEXT,
  ADD COLUMN "pickupOtpCiphertext" TEXT,
  ADD COLUMN "pickupOtpExpiresAt" TIMESTAMP(3),
  ADD COLUMN "pickupOtpAttempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "pickupOtpLockedUntil" TIMESTAMP(3),
  ADD COLUMN "riderCancelReason" "CancellationReason",
  ADD COLUMN "captainCancelReason" "CancellationReason";
ALTER TABLE "CaptainLocation" ADD COLUMN "accuracyM" DOUBLE PRECISION NOT NULL DEFAULT 1000;

CREATE TABLE "CaptainProfile" (
  "userId" TEXT NOT NULL,
  "approvalStatus" "CaptainApprovalStatus" NOT NULL DEFAULT 'PENDING',
  "serviceAreas" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "online" BOOLEAN NOT NULL DEFAULT false,
  "penaltyDue" DECIMAL(10,2) NOT NULL DEFAULT 0,
  "penaltyLocked" BOOLEAN NOT NULL DEFAULT false,
  "approvedAt" TIMESTAMP(3),
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CaptainProfile_pkey" PRIMARY KEY ("userId"),
  CONSTRAINT "CaptainProfile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "CaptainProfile_approvalStatus_online_idx" ON "CaptainProfile"("approvalStatus", "online");
CREATE INDEX "CaptainProfile_penaltyLocked_idx" ON "CaptainProfile"("penaltyLocked");

CREATE TABLE "DispatchOffer" (
  "id" TEXT NOT NULL,
  "bookingId" TEXT NOT NULL,
  "captainId" TEXT NOT NULL,
  "status" "DispatchOfferStatus" NOT NULL DEFAULT 'OFFERED',
  "radiusKm" INTEGER NOT NULL,
  "offeredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "respondedAt" TIMESTAMP(3),
  CONSTRAINT "DispatchOffer_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "DispatchOffer_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "DispatchOffer_bookingId_captainId_key" ON "DispatchOffer"("bookingId", "captainId");
CREATE INDEX "DispatchOffer_bookingId_status_expiresAt_idx" ON "DispatchOffer"("bookingId", "status", "expiresAt");
CREATE INDEX "DispatchOffer_captainId_status_idx" ON "DispatchOffer"("captainId", "status");

CREATE TABLE "IdempotencyRecord" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  "route" TEXT NOT NULL,
  "response" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "IdempotencyRecord_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "IdempotencyRecord_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "IdempotencyRecord_userId_route_key_key" ON "IdempotencyRecord"("userId", "route", "key");
CREATE INDEX "IdempotencyRecord_expiresAt_idx" ON "IdempotencyRecord"("expiresAt");

CREATE TABLE "PenaltyLedger" (
  "id" TEXT NOT NULL,
  "captainId" TEXT NOT NULL,
  "bookingId" TEXT,
  "amount" DECIMAL(10,2) NOT NULL,
  "reason" TEXT NOT NULL,
  "settledAt" TIMESTAMP(3),
  "waivedAt" TIMESTAMP(3),
  "waivedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PenaltyLedger_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PenaltyLedger_captainId_fkey" FOREIGN KEY ("captainId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "PenaltyLedger_captainId_settledAt_waivedAt_idx" ON "PenaltyLedger"("captainId", "settledAt", "waivedAt");
CREATE INDEX "Booking_mode_scheduledAt_status_idx" ON "Booking"("mode", "scheduledAt", "status");
CREATE INDEX "Booking_status_scheduledAt_idx" ON "Booking"("status", "scheduledAt");
