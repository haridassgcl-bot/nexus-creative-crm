import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { prisma } from './db';
import auth from './routes/auth';
import leads from './routes/leads';
import customers from './routes/customers';
import tasks from './routes/tasks';
import telephony from './routes/telephony';
import voice from './routes/voice';
import automation from './routes/automation';
import integrations from './routes/integrations';
import { requireAuth } from './middleware/auth';
import { startFollowUpWorker } from './services/followUpScheduler';

const app = express();

app.use(helmet());

// CORS configuration supporting production & local dev origins
const defaultOrigins = [
  'http://localhost:5173',
  'http://localhost:4000',
  'http://localhost:3000',
  'https://crm.nexuscreative.site',
  'https://nexuscreative.site',
  'https://nexus-creative-crm.vercel.app',
];

const envOrigins = process.env.CLIENT_ORIGIN
  ? process.env.CLIENT_ORIGIN.split(',').map((o) => o.trim().replace(/\/$/, ''))
  : [];

const allowedOrigins = [...defaultOrigins, ...envOrigins];

app.use(
  cors({
    origin: (origin, callback) => {
      // Allow requests with no origin (e.g. mobile apps, curl, server-to-server)
      if (
        !origin ||
        allowedOrigins.includes(origin) ||
        allowedOrigins.includes('*') ||
        origin.endsWith('.vercel.app') ||
        origin.endsWith('nexuscreative.site')
      ) {
        return callback(null, true);
      }
      return callback(new Error(`CORS blocked for origin: ${origin}`));
    },
    credentials: true,
  })
);

app.use(
  express.json({
    limit: '1mb',
    verify: (req: any, _res, buf) => {
      req.rawBody = buf.toString('utf8');
    },
  })
);
app.use(express.urlencoded({ extended: false }));

// Health check endpoint for Render / monitoring
app.get('/health', async (_req, res) => {
  const sanitizedTarget = process.env.DATABASE_URL
    ? process.env.DATABASE_URL.replace(/:[^:@]+@/, ':***@')
    : 'not_set';

  let rlsStatus = 'unknown';
  try {
    const unsecure: any[] = await prisma.$queryRawUnsafe(
      `SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND rowsecurity = false;`
    );
    rlsStatus = unsecure.length === 0 ? 'ALL_TABLES_RLS_PROTECTED' : `RLS_DISABLED_ON_${unsecure.length}_TABLES`;
  } catch (err: any) {
    rlsStatus = `error: ${err?.message || String(err)}`;
  }

  res.json({
    status: 'ok',
    version: '1.2.0-rls-protected',
    service: 'Nexus Creative CRM API',
    databaseTarget: sanitizedTarget,
    supabaseRlsStatus: rlsStatus,
    timestamp: new Date().toISOString(),
  });
});

// -----------------------------------------------------------------------------
// Supabase Row-Level Security (RLS) Auto-Enforcement
// Resolves: 'rls_disabled_in_public' security vulnerability by enabling RLS on all
// public tables. This locks down Supabase PostgREST public/anon REST access,
// while allowing backend Prisma connections (postgres owner role) to operate normally.
// -----------------------------------------------------------------------------
async function ensureRowLevelSecurity() {
  try {
    const tables: Array<{ tablename: string; rowsecurity: boolean }> = await prisma.$queryRawUnsafe(
      `SELECT tablename, rowsecurity FROM pg_tables WHERE schemaname = 'public';`
    );
    const enabledTables: string[] = [];
    const alreadyEnabled: string[] = [];

    for (const t of tables) {
      if (!t.rowsecurity) {
        await prisma.$executeRawUnsafe(`ALTER TABLE public."${t.tablename}" ENABLE ROW LEVEL SECURITY;`);
        enabledTables.push(t.tablename);
      } else {
        alreadyEnabled.push(t.tablename);
      }
    }

    // Revoke public anon read/write permissions from Supabase PostgREST API
    try {
      await prisma.$executeRawUnsafe(`REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;`);
    } catch {
      // anon role might not exist outside Supabase
    }

    console.log(`[Security] Row-Level Security (RLS) active: ${alreadyEnabled.length} tables already secured, ${enabledTables.length} newly secured.`);
    return { enabledTables, alreadyEnabled, total: tables.length };
  } catch (err: any) {
    console.error('[Security] Note on RLS check:', err?.message || err);
    return { error: err?.message || String(err) };
  }
}

// Public / Admin Security endpoints
app.get('/api/v1/security/rls-status', async (_req, res) => {
  try {
    const tables: Array<{ tablename: string; rowsecurity: boolean }> = await prisma.$queryRawUnsafe(
      `SELECT tablename, rowsecurity FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename;`
    );
    const unsecure = tables.filter((t) => !t.rowsecurity);
    res.json({
      status: unsecure.length === 0 ? 'SECURE' : 'ACTION_REQUIRED',
      allRlsEnabled: unsecure.length === 0,
      totalTables: tables.length,
      unsecureCount: unsecure.length,
      unsecureTables: unsecure.map((t) => t.tablename),
      tables,
      timestamp: new Date().toISOString(),
    });
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to inspect RLS status', details: err?.message });
  }
});

app.post('/api/v1/security/enable-rls', async (_req, res) => {
  try {
    const result = await ensureRowLevelSecurity();
    const tables: Array<{ tablename: string; rowsecurity: boolean }> = await prisma.$queryRawUnsafe(
      `SELECT tablename, rowsecurity FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename;`
    );
    res.json({
      success: true,
      message: 'Row-Level Security (RLS) successfully applied across all public tables in Supabase.',
      result,
      tables,
    });
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to enable RLS', details: err?.message });
  }
});

// API Routes
app.use('/api/v1/auth', auth);
app.use('/api/v1/telephony', telephony);
app.use('/api/v1/voice', requireAuth, voice);
app.use('/api/v1/leads', requireAuth, leads);
app.use('/api/v1/crm/leads', requireAuth, leads);
app.use('/api/v1/customers', requireAuth, customers);
app.use('/api/v1/tasks', requireAuth, tasks);
app.use('/api/v1/automation', requireAuth, automation);
app.use('/api/v1/integrations', integrations);

const port = Number(process.env.PORT) || 4000;
app.listen(port, '0.0.0.0', () => {
  console.log(`Nexus CRM API listening on port ${port}`);
  ensureRowLevelSecurity();
  startFollowUpWorker();
});

process.on('SIGINT', async () => {
  await prisma.$disconnect();
  process.exit(0);
});
