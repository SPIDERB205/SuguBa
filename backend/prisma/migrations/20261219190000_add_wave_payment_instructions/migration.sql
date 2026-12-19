ALTER TABLE "payment_instruction_settings"
  ADD COLUMN "wavePhone" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "waveHolderName" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "waveEnabled" BOOLEAN NOT NULL DEFAULT false;
