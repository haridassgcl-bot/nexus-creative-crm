import { PrismaClient } from '@prisma/client';

export function resolveDatabaseUrl(rawUrl?: string): string {
  if (!rawUrl) return '';
  let url = rawUrl.trim().replace(/^["']|["']$/g, '');

  // If the user only entered their password in Render (e.g. postgresql://Haridass%40123 or Haridass@123)
  // automatically assemble the full Supabase pooler URL!
  if (!url.includes('pooler.supabase.com') && !url.includes('.supabase.co')) {
    const rawPass = url.replace(/^(postgres(ql)?:\/\/)?/, '').replace(/^postgres:/, '').replace(/\/postgres.*$/, '');
    const encodedPass = encodeURIComponent(decodeURIComponent(rawPass));
    const assembled = `postgresql://postgres.iigpblexvkfveoclvwuk:${encodedPass}@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres?pgbouncer=true`;
    console.log('[Database] Auto-assembled full Supabase URL from password');
    return assembled;
  }

  // Strip accidental prefixes like 'DATABASE_URL='
  const protoIdx = url.search(/postgres(ql)?:\/\//i);
  if (protoIdx !== -1) {
    url = url.substring(protoIdx);
  }

  // Safely extract credentials even if the password contains '@', '#', or special characters
  const protocolEndIdx = url.indexOf('://');
  const lastAtIdx = url.lastIndexOf('@');

  if (protocolEndIdx !== -1 && lastAtIdx !== -1 && lastAtIdx > protocolEndIdx) {
    const creds = url.substring(protocolEndIdx + 3, lastAtIdx);
    const colonIdx = creds.indexOf(':');

    if (colonIdx !== -1) {
      const user = creds.substring(0, colonIdx);
      const rawPassword = creds.substring(colonIdx + 1);
      const afterAt = url.substring(lastAtIdx + 1);

      const encodedPassword = encodeURIComponent(decodeURIComponent(rawPassword));
      const poolerUser = user.includes('.') ? user : `${user}.iigpblexvkfveoclvwuk`;
      const poolerHost = 'aws-0-ap-southeast-1.pooler.supabase.com:6543';

      let pathAndQuery = afterAt.includes('/') ? afterAt.substring(afterAt.indexOf('/')) : '/postgres';
      if (!pathAndQuery.includes('pgbouncer=true')) {
        pathAndQuery += (pathAndQuery.includes('?') ? '&' : '?') + 'pgbouncer=true';
      }

      const resolved = `postgresql://${poolerUser}:${encodedPassword}@${poolerHost}${pathAndQuery}`;
      return resolved;
    }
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
