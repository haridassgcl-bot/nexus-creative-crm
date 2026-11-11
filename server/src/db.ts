import { PrismaClient } from '@prisma/client';

function resolveDatabaseUrl(rawUrl?: string): string {
  if (!rawUrl) return '';
  let url = rawUrl.trim();

  // If set to ap-south-1, correct to ap-southeast-1 (Singapore)
  url = url.replace('aws-0-ap-south-1.pooler.supabase.com', 'aws-0-ap-southeast-1.pooler.supabase.com');

  // Automatically convert Supabase IPv6 direct hostname to IPv4 connection pooler (ap-southeast-1)
  const directMatch = url.match(
    /^postgresql:\/\/([^:]+):([^@]+)@db\.([a-z0-9]+)\.supabase\.co(?::5432)?\/([^?]*)(?:\?(.*))?$/
  );

  if (directMatch) {
    const [, user, password, projectRef, dbName, query] = directMatch;
    const poolerUser = user.includes('.') ? user : `${user}.${projectRef}`;
    const poolerHost = 'aws-0-ap-southeast-1.pooler.supabase.com:6543';
    const existingParams = query ? query.split('&').filter((p) => !p.startsWith('pgbouncer=')) : [];
    existingParams.push('pgbouncer=true');
    const queryStr = existingParams.join('&');
    const resolved = `postgresql://${poolerUser}:${password}@${poolerHost}/${dbName || 'postgres'}?${queryStr}`;
    console.log(`[Database] Auto-routed direct Supabase URL to IPv4 connection pooler (ap-southeast-1)`);
    return resolved;
  }

  return url;
}

const activeDbUrl = resolveDatabaseUrl(process.env.DATABASE_URL);
if (activeDbUrl) {
  process.env.DATABASE_URL = activeDbUrl;
}

export const prisma = new PrismaClient({
  datasources: {
    db: {
      url: activeDbUrl || process.env.DATABASE_URL,
    },
  },
});
