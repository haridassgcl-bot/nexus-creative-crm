-- =============================================================================
-- Nexus Creative CRM - Supabase Row-Level Security (RLS) Resolution Script
-- Fixes: rls_disabled_in_public
-- =============================================================================
-- Instructions:
-- 1. Open your Supabase Dashboard: https://supabase.com/dashboard/project/iigpblexvkfveoclvwuk
-- 2. Go to "SQL Editor" from the left sidebar.
-- 3. Click "New Query", paste this entire script, and click "Run".
-- =============================================================================

-- Step 1: Enable Row-Level Security (RLS) on all CRM public tables
ALTER TABLE IF EXISTS public."User" ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public."Lead" ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public."Customer" ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public."Task" ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public."Project" ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public."_prisma_migrations" ENABLE ROW LEVEL SECURITY;

-- Step 2: Dynamically ensure RLS is enabled on ANY other public schema tables
DO $$
DECLARE
    tbl text;
BEGIN
    FOR tbl IN
        SELECT tablename FROM pg_tables WHERE schemaname = 'public'
    LOOP
        EXECUTE 'ALTER TABLE public."' || tbl || '" ENABLE ROW LEVEL SECURITY;';
    END LOOP;
END $$;

-- Step 3: Revoke public/unauthenticated REST access from Supabase PostgREST
-- This blocks any public anon user from querying or mutating data via Supabase REST API
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM anon;

-- Note: The Nexus Creative CRM backend (Prisma on Render) connects via the 'postgres' superuser/owner role,
-- which by default bypasses Row-Level Security and retains 100% full read/write functionality!

-- Step 4: Verify and display RLS status on all public tables
SELECT
    tablename,
    rowsecurity AS rls_enabled
FROM pg_tables
WHERE schemaname = 'public'
ORDER BY tablename;
