import { PrismaClient } from '@prisma/client';

export function resolveDatabaseUrl(rawUrl?: string): string {
  if (!rawUrl) return '';
  let url = rawUrl.trim();

  // Strip accidental surrounding quotes: "..." or '...'
  url = url.replace(/^["']|["']$/g, '').trim();

  // Ensure it starts with postgresql:// protocol
  if (!url.startsWith('postgresql://') && !url.startsWith('postgres://')) {
    url = `postgresql://${url.replace(/^[^/]*\/\//, '')}`;
  }

  // If set to ap-south-1, correct to ap-southeast-1 (Singapore)
  url = url.replace('aws-0-ap-south-1.pooler.supabase.com', 'aws-0-ap-southeast-1.pooler.supabase.com');

  // Ensure pooler username has the project ref
  if (url.includes('pooler.supabase.com') && !url.includes('.iigpblexvkfveoclvwuk:')) {
    url = url.replace('//postgres:', '//postgres.iigpblexvkfveoclvwuk:');
  }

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
    return resolved;
  }

  return url;
}

export const activeDbUrl = resolveDatabaseUrl(process.env.DATABASE_URL);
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
