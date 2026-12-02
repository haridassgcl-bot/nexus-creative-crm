import { prisma } from '../db';
import { decryptToken, encryptToken } from './crypto';

const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GMAIL_API_BASE = 'https://gmail.googleapis.com/gmail/v1';

const GMAIL_SCOPES = [
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/userinfo.email',
].join(' ');

export function isGmailOAuthConfigured(): boolean {
  return Boolean(
    process.env.GOOGLE_CLIENT_ID?.trim() &&
    process.env.GOOGLE_CLIENT_SECRET?.trim() &&
    getGmailRedirectUri()
  );
}

export function getGmailRedirectUri(): string {
  if (process.env.GOOGLE_REDIRECT_URI?.trim()) {
    return process.env.GOOGLE_REDIRECT_URI.trim();
  }
  const backend = (process.env.BACKEND_URL || 'https://nexus-creative-crm.onrender.com').trim().replace(/\/$/, '');
  return `${backend}/api/v1/integrations/gmail/callback`;
}

export function buildGmailAuthUrl(stateToken: string): string {
  const clientId = (process.env.GOOGLE_CLIENT_ID || '').trim();
  if (!clientId) {
    throw new Error('GOOGLE_CLIENT_ID is not configured.');
  }

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: getGmailRedirectUri(),
    response_type: 'code',
    scope: GMAIL_SCOPES,
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
    state: stateToken,
  });

  return `${GOOGLE_AUTH_URL}?${params.toString()}`;
}

export async function exchangeCodeAndSaveGmail(code: string, userId: string) {
  const clientId = (process.env.GOOGLE_CLIENT_ID || '').trim();
  const clientSecret = (process.env.GOOGLE_CLIENT_SECRET || '').trim();
  const redirectUri = getGmailRedirectUri();

  if (!clientId || !clientSecret) {
    throw new Error('Google OAuth client credentials (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET) are missing.');
  }

  const tokenRes = await fetch(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
    }),
  });

  const tokenData = (await tokenRes.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
    error?: string;
    error_description?: string;
  };

  if (!tokenRes.ok || !tokenData.access_token) {
    throw new Error(tokenData.error_description || tokenData.error || 'Failed to exchange Google OAuth code.');
  }

  // Fetch connected Gmail address
  const profileRes = await fetch(`${GMAIL_API_BASE}/users/me/profile`, {
    headers: { Authorization: `Bearer ${tokenData.access_token}` },
  });
  const profileData = (await profileRes.json()) as { emailAddress?: string; error?: { message?: string } };
  const email = profileData.emailAddress || 'connected-gmail@gmail.com';

  const existing = await prisma.gmailIntegration.findUnique({ where: { userId } });
  const encryptedAccessToken = encryptToken(tokenData.access_token);
  const encryptedRefreshToken = tokenData.refresh_token
    ? encryptToken(tokenData.refresh_token)
    : existing?.encryptedRefreshToken || '';

  const tokenExpiry = tokenData.expires_in
    ? new Date(Date.now() + tokenData.expires_in * 1000)
    : null;

  const saved = await prisma.gmailIntegration.upsert({
    where: { userId },
    create: {
      userId,
      email,
      encryptedAccessToken,
      encryptedRefreshToken,
      tokenExpiry,
      scope: tokenData.scope || GMAIL_SCOPES,
      active: true,
    },
    update: {
      email,
      encryptedAccessToken,
      encryptedRefreshToken,
      tokenExpiry,
      scope: tokenData.scope || GMAIL_SCOPES,
      active: true,
    },
  });

  await prisma.communicationLog.create({
    data: {
      channel: 'GMAIL',
      direction: 'OUTBOUND',
      recipient: email,
      subject: 'Gmail OAuth Connected',
      message: `Gmail account ${email} connected with encrypted token storage.`,
      status: 'SENT',
    },
  });

  return { id: saved.id, email: saved.email, tokenExpiry: saved.tokenExpiry };
}

async function getValidAccessToken(userId?: string): Promise<{ accessToken: string; fromEmail: string }> {
  const integration = userId
    ? await prisma.gmailIntegration.findFirst({ where: { userId, active: true } })
    : await prisma.gmailIntegration.findFirst({ where: { active: true }, orderBy: { updatedAt: 'desc' } });

  if (!integration) {
    throw new Error('No active Gmail account connected. Connect Gmail in the Automation dashboard.');
  }

  const isExpired =
    integration.tokenExpiry && integration.tokenExpiry.getTime() < Date.now() + 60_000;

  if (!isExpired) {
    return {
      accessToken: decryptToken(integration.encryptedAccessToken),
      fromEmail: integration.email,
    };
  }

  if (!integration.encryptedRefreshToken) {
    throw new Error('Gmail token expired and no refresh token is stored. Please reconnect Gmail.');
  }

  const refreshToken = decryptToken(integration.encryptedRefreshToken);
  const clientId = (process.env.GOOGLE_CLIENT_ID || '').trim();
  const clientSecret = (process.env.GOOGLE_CLIENT_SECRET || '').trim();

  const refreshRes = await fetch(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
  });

  const refreshData = (await refreshRes.json()) as {
    access_token?: string;
    expires_in?: number;
    error?: string;
    error_description?: string;
  };

  if (!refreshRes.ok || !refreshData.access_token) {
    throw new Error(refreshData.error_description || refreshData.error || 'Failed to refresh Gmail access token.');
  }

  await prisma.gmailIntegration.update({
    where: { id: integration.id },
    data: {
      encryptedAccessToken: encryptToken(refreshData.access_token),
      tokenExpiry: refreshData.expires_in
        ? new Date(Date.now() + refreshData.expires_in * 1000)
        : integration.tokenExpiry,
    },
  });

  return {
    accessToken: refreshData.access_token,
    fromEmail: integration.email,
  };
}

function encodeBase64Url(str: string): string {
  return Buffer.from(str, 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

export async function sendGmailFollowUp(params: {
  to: string;
  subject: string;
  bodyText: string;
  leadId?: string;
  userId?: string;
}) {
  const { to, subject, bodyText, leadId, userId } = params;

  try {
    const { accessToken, fromEmail } = await getValidAccessToken(userId);
    const mimeMessage = [
      `From: Nexus Creative CRM <${fromEmail}>`,
      `To: ${to}`,
      `Subject: ${subject}`,
      'MIME-Version: 1.0',
      'Content-Type: text/plain; charset="UTF-8"',
      '',
      bodyText,
    ].join('\r\n');

    const raw = encodeBase64Url(mimeMessage);

    const sendRes = await fetch(`${GMAIL_API_BASE}/users/me/messages/send`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ raw }),
    });

    const payload = (await sendRes.json()) as { id?: string; error?: { message?: string } };
    if (!sendRes.ok || !payload.id) {
      const errMsg = payload.error?.message || `Gmail API HTTP ${sendRes.status}`;
      await prisma.communicationLog.create({
        data: {
          leadId,
          channel: 'GMAIL',
          direction: 'OUTBOUND',
          recipient: to,
          subject,
          message: bodyText,
          status: 'FAILED',
          errorMessage: errMsg,
        },
      });
      throw new Error(errMsg);
    }

    await prisma.communicationLog.create({
      data: {
        leadId,
        channel: 'GMAIL',
        direction: 'OUTBOUND',
        recipient: to,
        subject,
        message: bodyText,
        externalMessageId: payload.id,
        status: 'SENT',
      },
    });

    return { success: true, messageId: payload.id, from: fromEmail };
  } catch (err: any) {
    const msg = err?.message || 'Gmail send failed';
    // Avoid double-logging if already logged above
    if (!msg.includes('Gmail API HTTP')) {
      await prisma.communicationLog.create({
        data: {
          leadId,
          channel: 'GMAIL',
          direction: 'OUTBOUND',
          recipient: to,
          subject,
          message: bodyText,
          status: 'FAILED',
          errorMessage: msg,
        },
      }).catch(() => undefined);
    }
    throw err;
  }
}
