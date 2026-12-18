import { Router, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { prisma } from '../db';
import { JWT_SECRET, requireAuth } from '../middleware/auth';
import {
  buildGmailAuthUrl,
  exchangeCodeAndSaveGmail,
  getGmailRedirectUri,
  isGmailOAuthConfigured,
  sendGmailFollowUp,
} from '../services/gmail';
import {
  isWhatsAppConfigured,
  normalizeWhatsAppDigits,
  sendWhatsAppMessage,
  verifyMetaWebhookSignature,
} from '../services/whatsapp';
import { cancelFollowUpsForLead } from '../services/followUpScheduler';

const router = Router();

// -----------------------------------------------------------------------------
// GET /api/v1/integrations/status (Protected)
// Returns connection status for Meta WhatsApp Cloud API & Gmail OAuth
// -----------------------------------------------------------------------------
router.get('/status', requireAuth, async (req: Request, res: Response) => {
  try {
    const gmail = await prisma.gmailIntegration.findFirst({
      where: { active: true },
      orderBy: { updatedAt: 'desc' },
      select: {
        id: true,
        email: true,
        tokenExpiry: true,
        scope: true,
        active: true,
        updatedAt: true,
      },
    });

    const backendBase = (process.env.BACKEND_URL || 'https://nexus-creative-crm.onrender.com').trim().replace(/\/$/, '');

    return res.json({
      whatsapp: {
        configured: isWhatsAppConfigured(),
        phoneNumberIdSet: Boolean(process.env.WHATSAPP_PHONE_NUMBER_ID?.trim()),
        verifyTokenSet: Boolean(process.env.WHATSAPP_VERIFY_TOKEN?.trim()),
        webhookUrl: `${backendBase}/api/v1/integrations/whatsapp/webhook`,
      },
      gmail: {
        oauthConfigured: isGmailOAuthConfigured(),
        redirectUri: getGmailRedirectUri(),
        connected: Boolean(gmail),
        account: gmail || null,
      },
    });
  } catch (err: any) {
    console.error('[Integrations] Status check failed:', err);
    return res.status(500).json({ error: 'Failed to inspect integration status' });
  }
});

// -----------------------------------------------------------------------------
// GET /api/v1/integrations/gmail/auth-url (Protected)
// Generates Google OAuth consent URL with signed state
// -----------------------------------------------------------------------------
router.get('/gmail/auth-url', requireAuth, (req: Request, res: Response) => {
  if (!isGmailOAuthConfigured()) {
    return res.status(400).json({
      error: 'Google OAuth credentials (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET) are not configured on Render.',
      redirectUri: getGmailRedirectUri(),
    });
  }

  const rawReturnTo =
    (typeof req.query.returnTo === 'string' && req.query.returnTo) ||
    (typeof req.headers.origin === 'string' && req.headers.origin) ||
    '';
  const safeReturnTo =
    /^https?:\/\/(localhost(:\d+)?|127\.0\.0\.1(:\d+)?|[a-z0-9-]+\.vercel\.app|([a-z0-9-]+\.)?nexuscreative\.site)$/i.test(rawReturnTo)
      ? rawReturnTo.replace(/\/$/, '')
      : undefined;

  const stateToken = jwt.sign(
    { userId: req.user!.id, purpose: 'gmail_oauth', ...(safeReturnTo ? { returnTo: safeReturnTo } : {}) },
    JWT_SECRET,
    { expiresIn: '15m' }
  );

  const authUrl = buildGmailAuthUrl(stateToken);
  return res.json({ authUrl, redirectUri: getGmailRedirectUri() });
});

// -----------------------------------------------------------------------------
// GET /api/v1/integrations/gmail/callback (Public OAuth redirect URI)
// Exchanges authorization code, encrypts tokens, and persists GmailIntegration
// -----------------------------------------------------------------------------
router.get('/gmail/callback', async (req: Request, res: Response) => {
  const code = typeof req.query.code === 'string' ? req.query.code : '';
  const state = typeof req.query.state === 'string' ? req.query.state : '';
  const oauthError = typeof req.query.error === 'string' ? req.query.error : '';

  const defaultFrontend = (process.env.FRONTEND_URL || 'https://nexus-creative-crm.vercel.app').trim().replace(/\/$/, '');

  let decoded: { userId?: string; purpose?: string; returnTo?: string } = {};
  if (state) {
    try {
      decoded = jwt.verify(state, JWT_SECRET) as { userId?: string; purpose?: string; returnTo?: string };
    } catch {
      return res.status(400).send('Invalid or expired OAuth state.');
    }
  }

  const frontendBase = decoded.returnTo || defaultFrontend;

  if (oauthError) {
    return res.redirect(`${frontendBase}/?gmail=error&reason=${encodeURIComponent(oauthError)}`);
  }

  if (!code || !state) {
    return res.status(400).send('Missing OAuth code or state parameter.');
  }

  try {
    if (!decoded.userId || decoded.purpose !== 'gmail_oauth') {
      return res.status(400).send('Invalid OAuth state.');
    }

    const saved = await exchangeCodeAndSaveGmail(code, decoded.userId);
    return res.redirect(`${frontendBase}/?gmail=connected&email=${encodeURIComponent(saved.email)}`);
  } catch (err: any) {
    console.error('[Gmail OAuth] Callback failed:', err);
    return res.redirect(
      `${frontendBase}/?gmail=error&reason=${encodeURIComponent(err?.message || 'oauth_failed')}`
    );
  }
});

// -----------------------------------------------------------------------------
// POST /api/v1/integrations/gmail/disconnect (Protected)
// -----------------------------------------------------------------------------
router.post('/gmail/disconnect', requireAuth, async (_req: Request, res: Response) => {
  await prisma.gmailIntegration.updateMany({
    where: { active: true },
    data: { active: false },
  });
  return res.json({ success: true, message: 'Gmail integration disconnected.' });
});

// -----------------------------------------------------------------------------
// POST /api/v1/integrations/gmail/send-test (Protected)
// -----------------------------------------------------------------------------
router.post('/gmail/send-test', requireAuth, async (req: Request, res: Response) => {
  const schema = z.object({
    to: z.string().email(),
    subject: z.string().min(1).max(200),
    bodyText: z.string().min(1).max(5000),
    leadId: z.string().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

  try {
    const result = await sendGmailFollowUp({
      ...parsed.data,
      userId: req.user!.id,
    });
    return res.json(result);
  } catch (err: any) {
    return res.status(502).json({ error: err?.message || 'Failed to send Gmail message' });
  }
});

// -----------------------------------------------------------------------------
// POST /api/v1/integrations/whatsapp/send (Protected)
// Sends outbound Meta WhatsApp Cloud API message with consent safeguards
// -----------------------------------------------------------------------------
router.post('/whatsapp/send', requireAuth, async (req: Request, res: Response) => {
  const schema = z.object({
    to: z.string().min(6).max(30),
    text: z.string().min(1).max(4096),
    leadId: z.string().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

  try {
    if (parsed.data.leadId) {
      const lead = await prisma.lead.findUnique({ where: { id: parsed.data.leadId } });
      if (lead && (lead.doNotContact || !lead.whatsappOptIn)) {
        return res.status(403).json({
          error: 'Customer has opted out of WhatsApp communications (Consent Safeguard).',
        });
      }
    }

    const result = await sendWhatsAppMessage(parsed.data);
    return res.json(result);
  } catch (err: any) {
    return res.status(502).json({ error: err?.message || 'WhatsApp send failed' });
  }
});

// -----------------------------------------------------------------------------
// GET /api/v1/integrations/whatsapp/webhook (Public Meta Verification)
// -----------------------------------------------------------------------------
router.get('/whatsapp/webhook', (req: Request, res: Response) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];
  const expectedToken = (process.env.WHATSAPP_VERIFY_TOKEN || '').trim();

  if (mode === 'subscribe' && expectedToken && token === expectedToken) {
    return res.status(200).send(String(challenge || ''));
  }
  return res.status(403).send('Forbidden: Invalid verify token');
});

// -----------------------------------------------------------------------------
// POST /api/v1/integrations/whatsapp/webhook (Public Meta Incoming Messages)
// Handles inbound customer replies, opt-outs ("STOP"), and stops scheduled follow-ups
// -----------------------------------------------------------------------------
router.post('/whatsapp/webhook', async (req: Request, res: Response) => {
  const signature = req.headers['x-hub-signature-256'] as string | undefined;
  const rawBody = (req as any).rawBody || JSON.stringify(req.body || {});
  if (!verifyMetaWebhookSignature(rawBody, signature)) {
    return res.status(401).json({ error: 'Invalid webhook signature' });
  }

  // Acknowledge immediately to Meta so retries are avoided
  res.status(200).json({ received: true });

  try {
    const entries = req.body?.entry || [];
    for (const entry of entries) {
      for (const change of entry?.changes || []) {
        const value = change?.value;
        const contacts = value?.contacts || [];
        const messages = value?.messages || [];

        for (const msg of messages) {
          const fromPhone = normalizeWhatsAppDigits(msg.from || '');
          const textBody = msg.text?.body || msg.button?.text || `[${msg.type || 'media'} message]`;
          const contactName = contacts[0]?.profile?.name || `WhatsApp ${fromPhone}`;

          // Find matching lead by last 10 digits
          const last10 = fromPhone.slice(-10);
          let lead = await prisma.lead.findFirst({
            where: {
              phone: { contains: last10 },
            },
            orderBy: { updatedAt: 'desc' },
          });

          if (!lead && fromPhone) {
            lead = await prisma.lead.create({
              data: {
                name: contactName,
                phone: `+${fromPhone}`,
                source: 'WHATSAPP',
                status: 'CONTACTED',
                notes: `[WhatsApp Inbound] Initial message: ${textBody}`,
              },
            });
          }

          await prisma.communicationLog.create({
            data: {
              leadId: lead?.id,
              channel: 'WHATSAPP',
              direction: 'INBOUND',
              recipient: fromPhone,
              message: textBody,
              externalMessageId: msg.id,
              status: 'RECEIVED',
            },
          });

          if (lead) {
            const isOptOut = /\b(stop|unsubscribe|opt out|opt-out|cancel)\b|வேண்டாம்/i.test(textBody);
            if (isOptOut) {
              await prisma.lead.update({
                where: { id: lead.id },
                data: {
                  whatsappOptIn: false,
                  doNotContact: true,
                  consentUpdatedAt: new Date(),
                  status: 'LOST',
                  notes: `${lead.notes || ''}\n[Opt-Out] Customer replied "${textBody}" via WhatsApp.`,
                },
              });
              await cancelFollowUpsForLead(lead.id, 'Customer opted out via WhatsApp');
            } else {
              // Stop-on-Reply safeguard: pause/cancel future automated reminders
              await cancelFollowUpsForLead(lead.id, 'Customer replied on WhatsApp');
              await prisma.lead.update({
                where: { id: lead.id },
                data: {
                  status: lead.status === 'NEW' ? 'CONTACTED' : lead.status,
                },
              });
              await prisma.task.create({
                data: {
                  title: `WhatsApp Reply from ${lead.name}`,
                  description: `Inbound message: "${textBody}". Automated follow-ups paused for review.`,
                  type: 'WHATSAPP',
                  status: 'OPEN',
                  dueAt: new Date(),
                  leadId: lead.id,
                },
              });
            }
          }
        }
      }
    }
  } catch (err) {
    console.error('[WhatsApp Webhook] Processing error:', err);
  }
});

export default router;
