-- =============================================================================
-- Nexus Creative CRM - Integrations & Day 1/3/5 Automation Migration
-- Run in Supabase SQL Editor:
-- https://supabase.com/dashboard/project/iigpblexvkfveoclvwuk/sql/new
-- =============================================================================

-- 1. Create Enums safely
DO $$ BEGIN
  CREATE TYPE "ChannelType" AS ENUM ('WHATSAPP', 'GMAIL', 'VOICE', 'SYSTEM');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "SequenceStatus" AS ENUM ('SCHEDULED', 'SENT', 'CANCELLED', 'FAILED', 'SKIPPED');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "CommDirection" AS ENUM ('INBOUND', 'OUTBOUND');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- 2. Add Customer Consent columns to Lead table
ALTER TABLE public."Lead"
  ADD COLUMN IF NOT EXISTS "whatsappOptIn" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "emailOptIn" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "doNotContact" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "consentUpdatedAt" TIMESTAMP(3);

-- 3. Create GmailIntegration table (encrypted OAuth tokens)
CREATE TABLE IF NOT EXISTS public."GmailIntegration" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "encryptedAccessToken" TEXT NOT NULL,
  "encryptedRefreshToken" TEXT NOT NULL,
  "tokenExpiry" TIMESTAMP(3),
  "scope" TEXT,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "GmailIntegration_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "GmailIntegration_userId_key"
  ON public."GmailIntegration"("userId");

-- 4. Create FollowUpSequence table (Day 1, Day 3, Day 5 scheduler)
CREATE TABLE IF NOT EXISTS public."FollowUpSequence" (
  "id" TEXT NOT NULL,
  "leadId" TEXT NOT NULL,
  "dayNumber" INTEGER NOT NULL,
  "channel" "ChannelType" NOT NULL DEFAULT 'WHATSAPP',
  "status" "SequenceStatus" NOT NULL DEFAULT 'SCHEDULED',
  "scheduledFor" TIMESTAMP(3) NOT NULL,
  "sentAt" TIMESTAMP(3),
  "cancelledAt" TIMESTAMP(3),
  "cancelReason" TEXT,
  "errorMessage" TEXT,
  "retryCount" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FollowUpSequence_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "FollowUpSequence_leadId_fkey"
    FOREIGN KEY ("leadId") REFERENCES public."Lead"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "FollowUpSequence_leadId_dayNumber_channel_key"
  ON public."FollowUpSequence"("leadId", "dayNumber", "channel");

CREATE INDEX IF NOT EXISTS "FollowUpSequence_status_scheduledFor_idx"
  ON public."FollowUpSequence"("status", "scheduledFor");

-- 5. Create CommunicationLog table (history & error logging)
CREATE TABLE IF NOT EXISTS public."CommunicationLog" (
  "id" TEXT NOT NULL,
  "leadId" TEXT,
  "channel" "ChannelType" NOT NULL,
  "direction" "CommDirection" NOT NULL,
  "recipient" TEXT,
  "subject" TEXT,
  "message" TEXT NOT NULL,
  "externalMessageId" TEXT,
  "status" TEXT NOT NULL,
  "errorMessage" TEXT,
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CommunicationLog_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CommunicationLog_leadId_fkey"
    FOREIGN KEY ("leadId") REFERENCES public."Lead"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "CommunicationLog_leadId_createdAt_idx"
  ON public."CommunicationLog"("leadId", "createdAt");

CREATE INDEX IF NOT EXISTS "CommunicationLog_channel_status_idx"
  ON public."CommunicationLog"("channel", "status");

-- 6. Enable Row-Level Security (RLS) on the new tables
ALTER TABLE public."GmailIntegration" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."FollowUpSequence" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."CommunicationLog" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;

-- Verify tables created
SELECT tablename, rowsecurity AS rls_enabled
FROM pg_tables
WHERE schemaname = 'public'
ORDER BY tablename;
