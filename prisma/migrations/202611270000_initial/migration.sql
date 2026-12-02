CREATE TYPE "Role" AS ENUM ('RIDER', 'CAPTAIN', 'ADMIN');
CREATE TYPE "TripType" AS ENUM ('ONE_WAY', 'ROUND_TRIP');
CREATE TYPE "BookingStatus" AS ENUM ('REQUESTED', 'ACCEPTED', 'COMPLETED', 'CANCELLED');

CREATE TABLE "User" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "passwordHash" TEXT NOT NULL,
  "role" "Role" NOT NULL DEFAULT 'RIDER',
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

CREATE TABLE "Booking" (
  "id" TEXT NOT NULL,
  "riderId" TEXT NOT NULL,
  "captainId" TEXT,
  "pickup" TEXT NOT NULL,
  "destination" TEXT NOT NULL,
  "type" "TripType" NOT NULL,
  "returnAt" TIMESTAMP(3),
  "category" TEXT NOT NULL,
  "distanceKm" DOUBLE PRECISION NOT NULL,
  "waitHours" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "total" DECIMAL(10,2) NOT NULL,
  "status" "BookingStatus" NOT NULL DEFAULT 'REQUESTED',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "acceptedAt" TIMESTAMP(3),
  "completedAt" TIMESTAMP(3),
  "cancelledAt" TIMESTAMP(3),
  CONSTRAINT "Booking_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Booking_riderId_fkey" FOREIGN KEY ("riderId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "Booking_captainId_fkey" FOREIGN KEY ("captainId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "Booking_status_createdAt_idx" ON "Booking"("status", "createdAt");
CREATE INDEX "Booking_riderId_idx" ON "Booking"("riderId");
CREATE INDEX "Booking_captainId_status_idx" ON "Booking"("captainId", "status");

CREATE TABLE "CaptainLocation" (
  "captainId" TEXT NOT NULL,
  "lat" DOUBLE PRECISION NOT NULL,
  "lng" DOUBLE PRECISION NOT NULL,
  "heading" DOUBLE PRECISION,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CaptainLocation_pkey" PRIMARY KEY ("captainId"),
  CONSTRAINT "CaptainLocation_captainId_fkey" FOREIGN KEY ("captainId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
