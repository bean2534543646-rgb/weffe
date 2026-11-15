-- Run once on an EXISTING bot database before deploying this version.
-- Additive only: preserves tickets, welcome records, settings and transcripts.
ALTER TABLE "shock_tickets"
  ADD COLUMN IF NOT EXISTS "idle_stage" text NOT NULL DEFAULT 'green',
  ADD COLUMN IF NOT EXISTS "idle_stage_at" timestamp with time zone NOT NULL DEFAULT now();
