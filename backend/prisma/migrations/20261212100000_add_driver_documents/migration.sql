CREATE TYPE "DriverDocumentType" AS ENUM (
  'IDENTITY_CARD',
  'DRIVING_LICENSE',
  'PROFILE_PHOTO',
  'PROOF_OF_ADDRESS',
  'VEHICLE_DOCUMENT',
  'OTHER'
);

CREATE TYPE "DriverDocumentStatus" AS ENUM (
  'PENDING',
  'APPROVED',
  'REJECTED'
);

CREATE TABLE "driver_documents" (
  "id" TEXT NOT NULL,
  "driverId" TEXT NOT NULL,
  "type" "DriverDocumentType" NOT NULL,
  "status" "DriverDocumentStatus" NOT NULL DEFAULT 'PENDING',
  "originalName" TEXT NOT NULL,
  "storedName" TEXT NOT NULL,
  "mimeType" TEXT NOT NULL,
  "size" INTEGER NOT NULL,
  "uploadedById" TEXT NOT NULL,
  "reviewedAt" TIMESTAMP(3),
  "reviewedById" TEXT,
  "reviewNote" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "driver_documents_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "driver_documents_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "driver_documents_storedName_key" ON "driver_documents"("storedName");
CREATE INDEX "driver_documents_driverId_status_createdAt_idx" ON "driver_documents"("driverId", "status", "createdAt");
