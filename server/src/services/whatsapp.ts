import crypto from 'crypto';
import { prisma } from '../db';

const META_GRAPH_VERSION = 'v21.0';

export function isWhatsAppConfigured(): boolean {
  return Boolean(
    process.env.WHATSAPP_ACCESS_TOKEN?.trim() &&
    process.env.WHATSAPP_PHONE_NUMBER_ID?.trim()
  );
}

/**
 * Normalize phone number to digits-only international format expected by Meta Cloud API.
 * Defaults 10-digit Indian numbers to prefix '91'.
 */
export function normalizeWhatsAppDigits(rawPhone: string): string {
  const digits = (rawPhone || '').replace(/[^0-9]/g, '');
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 11 && digits.startsWith('0')) return `91${digits.slice(1)}`;
  return digits;
}

/**
 * Verify X-Hub-Signature-256 header from Meta webhook if WHATSAPP_APP_SECRET is set.
 */
export function verifyMetaWebhookSignature(rawBody: string, signatureHeader?: string): boolean {
  const appSecret = (process.env.WHATSAPP_APP_SECRET || '').trim();
  if (!appSecret) return true; // Skip signature check if secret is not configured
  if (!signatureHeader || !signatureHeader.startsWith('sha256=')) return false;

  const expected = crypto
    .createHmac('sha256', appSecret)
    .update(rawBody, 'utf8')
    .digest('hex');
  const received = signatureHeader.slice(7);

  if (expected.length !== received.length) return false;
  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(received));
}

export async function sendWhatsAppMessage(params: {
  to: string;
  text: string;
  leadId?: string;
}) {
  const accessToken = (process.env.WHATSAPP_ACCESS_TOKEN || '').trim();
  const phoneNumberId = (process.env.WHATSAPP_PHONE_NUMBER_ID || '').trim();
  const normalizedTo = normalizeWhatsAppDigits(params.to);

  if (!accessToken || !phoneNumberId) {
    const errMsg = 'Meta WhatsApp Cloud API credentials (WHATSAPP_ACCESS_TOKEN / WHATSAPP_PHONE_NUMBER_ID) are not configured.';
    await prisma.communicationLog.create({
      data: {
        leadId: params.leadId,
        channel: 'WHATSAPP',
        direction: 'OUTBOUND',
        recipient: normalizedTo || params.to,
        message: params.text,
        status: 'FAILED',
        errorMessage: errMsg,
      },
    });
    throw new Error(errMsg);
  }

  if (!normalizedTo || normalizedTo.length < 10) {
    throw new Error(`Invalid WhatsApp phone number: ${params.to}`);
  }

  const endpoint = `https://graph.facebook.com/${META_GRAPH_VERSION}/${phoneNumberId}/messages`;

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: normalizedTo,
      type: 'text',
      text: { preview_url: false, body: params.text },
    }),
  });

  const payload = (await response.json()) as {
    messages?: Array<{ id: string }>;
    error?: { message?: string; code?: number; error_data?: { details?: string } };
  };

  if (!response.ok || !payload.messages?.[0]?.id) {
    const errMsg =
      payload.error?.error_data?.details ||
      payload.error?.message ||
      `Meta Cloud API HTTP ${response.status}`;

    await prisma.communicationLog.create({
      data: {
        leadId: params.leadId,
        channel: 'WHATSAPP',
        direction: 'OUTBOUND',
        recipient: normalizedTo,
        message: params.text,
        status: 'FAILED',
        errorMessage: errMsg,
        metadata: payload as any,
      },
    });

    throw new Error(errMsg);
  }

  const externalMessageId = payload.messages[0].id;
  await prisma.communicationLog.create({
    data: {
      leadId: params.leadId,
      channel: 'WHATSAPP',
      direction: 'OUTBOUND',
      recipient: normalizedTo,
      message: params.text,
      externalMessageId,
      status: 'SENT',
    },
  });

  return { success: true, messageId: externalMessageId, to: normalizedTo };
}
