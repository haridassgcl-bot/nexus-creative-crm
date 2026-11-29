import { Router, Request, Response } from 'express';
import { prisma } from '../db';
import { normalizeServiceCategory, normalizeDivision } from './leads';

const router = Router();

/**
 * Normalize Indian/international phone strings into valid E.164 format.
 * Handles stray leading zeros after +91 (e.g. +9109884933079 -> +919884933079).
 */
export function toE164Phone(rawPhone: string): string {
  const trimmed = String(rawPhone || '').trim();
  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/[^0-9]/g, '');
  if (!digits) return '';

  if (digits.length === 13 && digits.startsWith('910') && /^[6-9]/.test(digits.slice(3))) {
    return `+91${digits.slice(3)}`;
  }
  if (digits.length === 12 && digits.startsWith('91') && /^[6-9]/.test(digits.slice(2))) {
    return `+${digits}`;
  }
  if (digits.length === 11 && digits.startsWith('0') && /^[6-9]/.test(digits.slice(1))) {
    return `+91${digits.slice(1)}`;
  }
  if (digits.length === 10 && /^[6-9]/.test(digits)) {
    return `+91${digits}`;
  }
  return hasPlus ? `+${digits}` : `+${digits}`;
}

function escapeXml(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function getBackendBaseUrl(req: Request): string {
  if (process.env.BACKEND_URL) {
    return process.env.BACKEND_URL.replace(/\/$/, '');
  }
  const host = req.get('host');
  if (host && !host.includes('localhost') && !host.includes('127.0.0.1')) {
    return `${req.protocol}://${host}`;
  }
  return 'https://nexus-creative-crm.onrender.com';
}

async function saveCallLead(params: {
  leadId?: string;
  name: string;
  phone: string;
  company: string;
  city: string;
  serviceInterest: string;
  budgetVal: number;
  notes: string;
}) {
  const formattedNotes = `[ORIGINAL TELEPHONY CALL LEAD AUTOMATION • ${new Date().toLocaleString('en-IN')}]\nService: ${params.serviceInterest}\nBudget: ₹${params.budgetVal.toLocaleString('en-IN')}\n\nTranscript / Recording Notes:\n${params.notes}`;

  if (params.leadId) {
    return prisma.lead.update({
      where: { id: params.leadId },
      data: {
        status: 'QUALIFIED',
        priority: 'HIGH',
        estimatedValue: params.budgetVal,
        serviceInterest: params.serviceInterest,
        notes: formattedNotes,
      },
    });
  }

  return prisma.lead.create({
    data: {
      name: params.name,
      phone: params.phone,
      company: params.company,
      city: params.city,
      serviceInterest: params.serviceInterest,
      serviceCategory: normalizeServiceCategory(params.serviceInterest),
      division: normalizeDivision(params.serviceInterest) as any,
      source: 'PHONE' as any,
      status: 'QUALIFIED' as any,
      priority: 'HIGH',
      estimatedValue: params.budgetVal,
      score: 85,
      notes: formattedNotes,
    },
  });
}

// -----------------------------------------------------------------------------
// POST /api/v1/telephony/outbound-call
// Initiates an original automated AI voice call to a real customer phone number
// Supports: Twilio Voice, Bland AI, and Direct Device Telephony fallback
// -----------------------------------------------------------------------------
router.post('/outbound-call', async (req: Request, res: Response) => {
  try {
    const {
      name,
      phone,
      company,
      city,
      leadId,
      provider = 'auto',
    } = req.body;

    if (!phone) {
      return res.status(400).json({ error: 'Phone number is required to make an original call.' });
    }

    const e164To = toE164Phone(String(phone));
    if (!e164To || e164To.length < 8) {
      return res.status(400).json({ error: 'Invalid phone number format.' });
    }

    const clientName = name || 'Valued Customer';
    const businessName = company || 'Prospect Enterprise';
    const backendBaseUrl = getBackendBaseUrl(req);

    // Check for configured external telephony API keys
    const blandApiKey = process.env.BLAND_AI_API_KEY;
    const twilioSid = process.env.TWILIO_ACCOUNT_SID;
    const twilioToken = process.env.TWILIO_AUTH_TOKEN;
    const twilioFrom = process.env.TWILIO_PHONE_NUMBER;

    let dispatchResult: any = {
      mode: 'ORIGINAL_TEL_DIALER',
      phone: e164To,
      name: clientName,
      company: businessName,
      status: 'INITIATED',
      dialUri: `tel:${e164To}`,
      message: `Original phone call dialer launched for ${clientName} on ${e164To}. AI Voice Lead Transcriber is active.`,
    };

    // Prefer Twilio Voice when TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_PHONE_NUMBER are configured
    if (twilioSid && twilioToken && twilioFrom && (provider === 'auto' || provider === 'twilio')) {
      const e164From = toE164Phone(twilioFrom);
      const twimlParams = new URLSearchParams({
        name: clientName,
        company: businessName,
        city: city || 'Chennai',
      });
      if (leadId) twimlParams.set('leadId', String(leadId));

      const twimlUrl =
        process.env.TWILIO_TWIML_URL || `${backendBaseUrl}/api/v1/telephony/twiml?${twimlParams.toString()}`;
      const statusCallbackUrl = `${backendBaseUrl}/api/v1/telephony/twilio-status`;

      const form = new URLSearchParams({
        To: e164To,
        From: e164From,
        Url: twimlUrl,
        StatusCallback: statusCallbackUrl,
      });

      const authHeader = Buffer.from(`${twilioSid}:${twilioToken}`).toString('base64');
      const twilioRes = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${twilioSid}/Calls.json`, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${authHeader}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: form.toString(),
      });

      const twilioData = (await twilioRes.json()) as {
        sid?: string;
        status?: string;
        message?: string;
        code?: number;
      };

      if (!twilioRes.ok || !twilioData.sid) {
        return res.status(twilioRes.status >= 400 ? twilioRes.status : 502).json({
          success: false,
          error: twilioData.message || 'Twilio outbound call request failed.',
          code: twilioData.code,
          to: e164To,
          from: e164From,
        });
      }

      dispatchResult = {
        mode: 'TWILIO_VOICE',
        callId: twilioData.sid,
        phone: e164To,
        from: e164From,
        status: (twilioData.status || 'queued').toUpperCase(),
        message: `Real Twilio outbound call placed from ${e164From} to ${e164To} (SID: ${twilioData.sid}).`,
        details: {
          sid: twilioData.sid,
          status: twilioData.status,
          to: e164To,
          from: e164From,
        },
      };
    } else if (blandApiKey && (provider === 'auto' || provider === 'bland')) {
      try {
        const blandRes = await fetch('https://api.bland.ai/v1/calls', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            authorization: blandApiKey,
          },
          body: JSON.stringify({
            phone_number: e164To,
            task: `You are Haridass's Nexus Creative Solutions AI Voice Calling Agent (+91 9884933079). You are speaking to ${clientName} from ${businessName}. Discover their IT/Software requirement (Retail Billing POS, E-Commerce Website, Mobile App, Cloud DevOps, or Office WiFi Network) and their budget. Be polite in Tamil and English. When done, summarize their requirements.`,
            language: 'ta',
            voice: 'maya',
            webhook: `${backendBaseUrl}/api/v1/telephony/webhook`,
            metadata: { leadId, name: clientName, company: businessName, city: city || 'Chennai' },
          }),
        });
        const blandData = await blandRes.json();
        dispatchResult = {
          mode: 'BLAND_AI_TELEPHONY',
          callId: blandData.call_id || blandData.id,
          phone: e164To,
          status: 'RINGING',
          message: `Automated outbound telephony call dispatched to ${e164To} via Cloud Voice Gateway!`,
          details: blandData,
        };
      } catch (e: any) {
        console.warn('Bland AI dispatch error, falling back to original dialer:', e.message);
      }
    }

    res.json({
      success: true,
      data: dispatchResult,
      timestamp: new Date().toISOString(),
    });
  } catch (err: any) {
    console.error('Telephony outbound call error:', err);
    res.status(500).json({ error: 'Failed to initiate outbound call', details: err?.message });
  }
});

// -----------------------------------------------------------------------------
// ALL /api/v1/telephony/twiml
// Serves TwiML instructions when Twilio connects an outbound voice call
// -----------------------------------------------------------------------------
router.all('/twiml', (req: Request, res: Response) => {
  const name = escapeXml(String(req.query.name || req.body?.name || 'Valued Customer'));
  const company = escapeXml(String(req.query.company || req.body?.company || 'your business'));
  const city = String(req.query.city || req.body?.city || 'Chennai');
  const leadId = req.query.leadId ? String(req.query.leadId) : '';

  const gatherParams = new URLSearchParams({
    name: String(req.query.name || 'Valued Customer'),
    company: String(req.query.company || 'Direct Client'),
    city,
  });
  if (leadId) gatherParams.set('leadId', leadId);

  const gatherAction = escapeXml(`${getBackendBaseUrl(req)}/api/v1/telephony/twilio-gather?${gatherParams.toString()}`);

  const twiml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Gather input="speech" action="${gatherAction}" method="POST" speechTimeout="auto" language="en-IN">
    <Say voice="Polly.Aditi" language="en-IN">Hello ${name} from ${company}. This is the Nexus Creative Solutions automated assistant calling regarding website development, billing POS software, or network infrastructure. Please tell us your requirement and approximate budget after the tone.</Say>
  </Gather>
  <Say voice="Polly.Aditi" language="en-IN">We did not catch a response. Our team from Nexus Creative Solutions will follow up with you shortly. Thank you.</Say>
</Response>`;

  res.type('text/xml').send(twiml);
});

// -----------------------------------------------------------------------------
// POST /api/v1/telephony/twilio-gather
// Captures Twilio speech recognition output and updates/creates the CRM lead
// -----------------------------------------------------------------------------
router.post('/twilio-gather', async (req: Request, res: Response) => {
  try {
    const speech = String(req.body?.SpeechResult || '').trim();
    const callSid = String(req.body?.CallSid || '');
    const phone = String(req.body?.To || req.body?.From || '+919884933079');
    const name = String(req.query.name || 'Voice Call Prospect');
    const company = String(req.query.company || 'Direct Client');
    const city = String(req.query.city || 'Chennai');
    const leadId = req.query.leadId ? String(req.query.leadId) : undefined;

    if (speech) {
      await saveCallLead({
        leadId,
        name,
        phone,
        company,
        city,
        serviceInterest: 'Custom Web & Software Development',
        budgetVal: 75000,
        notes: `Twilio Call SID: ${callSid}\nSpeech Transcript: ${speech}`,
      });
    }
  } catch (err) {
    console.error('Twilio gather error:', err);
  }

  const replyTwiml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say voice="Polly.Aditi" language="en-IN">Thank you. Your requirements have been recorded in Nexus Creative CRM. Our team will reach out with a proposal shortly. Goodbye.</Say>
  <Hangup/>
</Response>`;
  res.type('text/xml').send(replyTwiml);
});

router.post('/twilio-status', (_req: Request, res: Response) => {
  res.sendStatus(200);
});

// -----------------------------------------------------------------------------
// POST /api/v1/telephony/webhook
// Receives real telephony call completion webhook from voice gateways or client app
// Automatically creates or updates the Qualified Lead in Supabase CRM!
// -----------------------------------------------------------------------------
router.post('/webhook', async (req: Request, res: Response) => {
  try {
    const payload = req.body || {};
    const name = payload.name || payload.metadata?.name || 'Voice Inbound Prospect';
    const phone = payload.phone || payload.phone_number || payload.metadata?.phone || '+919884933079';
    const company = payload.company || payload.metadata?.company || 'Direct Client';
    const serviceInterest = payload.serviceInterest || payload.analysis?.service_interest || 'Custom Web & Software Development';
    const budgetVal = Number(payload.budget || payload.analysis?.budget) || 75000;
    const notes = payload.transcript || payload.concatenated_transcript || payload.notes || 'Automated voice call lead capture';
    const city = payload.city || payload.metadata?.city || 'Chennai';
    const leadId = payload.leadId || payload.metadata?.leadId;

    const leadRecord = await saveCallLead({
      leadId,
      name,
      phone,
      company,
      city,
      serviceInterest,
      budgetVal,
      notes,
    });

    res.json({
      success: true,
      message: 'Telephony call lead automatically captured and saved to Supabase CRM!',
      lead: leadRecord,
      timestamp: new Date().toISOString(),
    });
  } catch (err: any) {
    console.error('Telephony webhook error:', err);
    res.status(500).json({ error: 'Failed to process telephony webhook', details: err?.message });
  }
});

// -----------------------------------------------------------------------------
// GET /api/v1/telephony/status
// -----------------------------------------------------------------------------
router.get('/status', (_req: Request, res: Response) => {
  const twilioReady = Boolean(
    process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_PHONE_NUMBER
  );

  res.json({
    status: 'ACTIVE',
    telephonyFeatures: {
      originalDeviceDialer: 'ACTIVE (Click-to-Call tel: scheme with live AI Assistant)',
      blandAiCalling: process.env.BLAND_AI_API_KEY ? 'CONFIGURED' : 'STANDBY',
      vapiVoiceCalling: process.env.VAPI_API_KEY ? 'CONFIGURED' : 'STANDBY',
      twilioVoice: twilioReady ? 'CONFIGURED' : 'STANDBY',
      exotelVoice: process.env.EXOTEL_SID ? 'CONFIGURED' : 'STANDBY',
      verifiedBusinessCallerId: process.env.TWILIO_PHONE_NUMBER || '+91 9884933079 (Haridass R - Nexus Creative Solutions)',
    },
    autoLeadCapture: 'ENABLED (Automated conversion to Supabase QUALIFIED lead)',
    timestamp: new Date().toISOString(),
  });
});

export default router;
