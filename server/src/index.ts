import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { prisma } from './db';
import auth from './routes/auth';
import leads from './routes/leads';
import customers from './routes/customers';
import tasks from './routes/tasks';
import { requireAuth } from './middleware/auth';

const app = express();

app.use(helmet());

// CORS configuration supporting production & local dev origins
const allowedOrigins = process.env.CLIENT_ORIGIN
  ? process.env.CLIENT_ORIGIN.split(',').map((o) => o.trim().replace(/\/$/, ''))
  : ['http://localhost:5173', 'https://crm.nexuscreative.site'];

app.use(
  cors({
    origin: (origin, callback) => {
      // Allow requests with no origin (e.g. mobile apps, curl, server-to-server)
      if (!origin || allowedOrigins.includes(origin) || allowedOrigins.includes('*')) {
        return callback(null, true);
      }
      return callback(new Error(`CORS blocked for origin: ${origin}`));
    },
    credentials: true,
  })
);

app.use(express.json({ limit: '1mb' }));

// Health check endpoint for Render / monitoring
app.get('/health', (_req, res) => {
  const sanitizedTarget = process.env.DATABASE_URL
    ? process.env.DATABASE_URL.replace(/:[^:@]+@/, ':***@')
    : 'not_set';

  res.json({
    status: 'ok',
    version: '1.0.5',
    service: 'Nexus Creative CRM API',
    databaseTarget: sanitizedTarget,
    timestamp: new Date().toISOString(),
  });
});

// API Routes
app.use('/api/v1/auth', auth);
app.use('/api/v1/leads', requireAuth, leads);
app.use('/api/v1/customers', requireAuth, customers);
app.use('/api/v1/tasks', requireAuth, tasks);

const port = Number(process.env.PORT) || 4000;
app.listen(port, '0.0.0.0', () => {
  console.log(`Nexus CRM API listening on port ${port}`);
});

process.on('SIGINT', async () => {
  await prisma.$disconnect();
  process.exit(0);
});
