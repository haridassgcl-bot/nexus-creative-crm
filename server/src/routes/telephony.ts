import { Router, Request, Response } from 'express';
import { prisma } from '../db';
import { normalizeServiceCategory, normalizeDivision } from './leads';

const router = Router();

type CallTurn = {
  role: 'assistant' | 'user';
  text: string;
  time: string;
};

type CallSession = {
  sessionId: string;
  callSid?: string;
  name: string;
  company: string;
  phone: string;
  city: string;
  serviceInterest: string;
  budget: number;
  leadId?: string;
  language: string;
  turns: number;
  history: CallTurn[];
  orderConfirmed: boolean;
  status: string;
  updatedAt: number;
};

const callSessions = new Map<string, CallSession>();
const SESSION_TTL_MS = 30 * 60 * 1000;
const MAX_CONVERSATION_TURNS = 8;

function pruneOldSessions() {
  const cutoff = Date.now() - SESSION_TTL_MS;
  for (const [key, session] of callSessions.entries()) {
    if (session.updatedAt < cutoff) {
      callSessions.delete(key);
    }
  }
}

function nowTimeStr(): string {
  return new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
}

function createOrGetSession(seed: {
  sessionId?: string;
  callSid?: string;
  name?: string;
  company?: string;
  phone?: string;
  city?: string;
  serviceInterest?: string;
  budget?: number;
  leadId?: string;
  language?: string;
}): CallSession {
  pruneOldSessions();

  if (seed.callSid && callSessions.has(seed.callSid)) {
    const existing = callSessions.get(seed.callSid)!;
    existing.updatedAt = Date.now();
    return existing;
  }
  if (seed.sessionId && callSessions.has(seed.sessionId)) {
    const existing = callSessions.get(seed.sessionId)!;
    if (seed.callSid && !existing.callSid) {
      existing.callSid = seed.callSid;
      callSessions.set(seed.callSid, existing);
    }
    existing.updatedAt = Date.now();
    return existing;
  }

  const sessionId = seed.sessionId || seed.callSid || `call-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const session: CallSession = {
    sessionId,
    callSid: seed.callSid,
    name: seed.name || 'Valued Customer',
    company: seed.company || 'your business',
    phone: seed.phone || '+919884933079',
    city: seed.city || 'Chennai',
    serviceInterest: seed.serviceInterest || 'Custom Web & Software Development',
    budget: Number(seed.budget) > 0 ? Number(seed.budget) : 75000,
    leadId: seed.leadId || undefined,
    language: seed.language || 'en',
    turns: 0,
    history: [],
    orderConfirmed: false,
    status: 'INITIATED',
    updatedAt: Date.now(),
  };

  callSessions.set(sessionId, session);
  if (seed.callSid) {
    callSessions.set(seed.callSid, session);
  }
  return session;
}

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
  const configured = (process.env.BACKEND_URL || '').trim();
  if (/^https?:\/\/[^\s<>]+$/i.test(configured)) {
    return configured.replace(/\/$/, '');
  }
  const host = req.get('host');
  if (host && !host.includes('localhost') && !host.includes('127.0.0.1')) {
    return `${req.protocol}://${host}`;
  }
  return 'https://nexus-creative-crm.onrender.com';
}

function getTtsConfig(language: string) {
  if (language === 'ta' && process.env.TWILIO_TA_VOICE) {
    return {
      voice: process.env.TWILIO_TA_VOICE,
      sayLang: 'ta-IN',
      gatherLang: 'ta-IN',
      allowTamilScript: true,
    };
  }
  return {
    voice: process.env.TWILIO_VOICE || 'Polly.Aditi',
    sayLang: process.env.TWILIO_LANGUAGE || 'en-IN',
    gatherLang: process.env.TWILIO_GATHER_LANGUAGE || 'en-IN',
    allowTamilScript: false,
  };
}

function extractBudgetAndService(speech: string, currentService: string, currentBudget: number) {
  const lower = speech.toLowerCase();
  let serviceInterest = currentService;
  let budget = currentBudget;

  if (lower.includes('billing') || lower.includes('pos') || lower.includes('gst')) {
    serviceInterest = 'Retail Billing & POS Software SaaS';
  } else if (lower.includes('ecommerce') || lower.includes('online store') || lower.includes('shop')) {
    serviceInterest = 'E-Commerce Website & Payment Gateway';
  } else if (lower.includes('mobile app') || lower.includes('android') || lower.includes('ios')) {
    serviceInterest = 'Mobile Application (Android & iOS)';
  } else if (lower.includes('network') || lower.includes('wifi') || lower.includes('firewall')) {
    serviceInterest = 'Office Network & Enterprise WiFi Infrastructure';
  } else if (lower.includes('cloud') || lower.includes('devops') || lower.includes('hosting')) {
    serviceInterest = 'Cloud Architecture & DevOps Deployment';
  } else if (lower.includes('website') || lower.includes('web')) {
    serviceInterest = 'Custom Web & Software Development';
  }

  const bMatch = speech.match(/(?:rs\.?|inr|rupees|₹)?\s*(\d[\d,]*(?:\.\d+)?)\s*(k|thousand|lakh|lac)?/i);
  if (bMatch) {
    let val = parseFloat(bMatch[1].replace(/,/g, ''));
    const unit = (bMatch[2] || '').toLowerCase();
    if (unit === 'k' || unit === 'thousand') val *= 1000;
    if (unit === 'lakh' || unit === 'lac') val *= 100000;
    if (val >= 5000) budget = Math.round(val);
  }

  return { serviceInterest, budget };
}

type AgentDecision = {
  reply: string;
  orderConfirmed: boolean;
  shouldHangup: boolean;
  serviceInterest: string;
  finalBudget: number;
};

function fallbackOrderReply(session: CallSession, userSpeech: string): AgentDecision {
  const lower = userSpeech.toLowerCase();
  const { serviceInterest, budget } = extractBudgetAndService(userSpeech, session.serviceInterest, session.budget);

  const isDecline = /\b(no|not interested|cancel|later|busy|callback|call back|tomorrow|don't want|dont want)\b/i.test(lower);
  const isConfirm = /\b(yes|yeah|yep|ok|okay|confirm|confirmed|finalize|finalise|proceed|book|go ahead|agreed|sure|done)\b/i.test(lower);

  if (isConfirm && !isDecline) {
    return {
      reply: `Thank you ${session.name}. Your order for ${serviceInterest} at ${budget.toLocaleString('en-IN')} rupees is now confirmed. Our team led by Haridass will send the GST invoice and kickoff schedule on WhatsApp and email shortly. Thank you for choosing Nexus Creative Solutions.`,
      orderConfirmed: true,
      shouldHangup: true,
      serviceInterest,
      finalBudget: budget,
    };
  }

  if (isDecline || session.turns >= MAX_CONVERSATION_TURNS) {
    return {
      reply: `Understood ${session.name}. I have noted your details for ${serviceInterest} and our manager Haridass will follow up with a detailed proposal on WhatsApp. Thank you for your time.`,
      orderConfirmed: false,
      shouldHangup: true,
      serviceInterest,
      finalBudget: budget,
    };
  }

  return {
    reply: `Thank you for sharing that. We can deliver ${serviceInterest} at ${budget.toLocaleString('en-IN')} rupees with full setup, GST invoice, and support. Would you like me to confirm and finalize this order for you today?`,
    orderConfirmed: false,
    shouldHangup: false,
    serviceInterest,
    finalBudget: budget,
  };
}

async function generateAiOrderReply(session: CallSession, userSpeech: string, allowTamilScript: boolean): Promise<AgentDecision> {
  const apiKey = (process.env.OPENAI_API_KEY || '').trim();
  if (!apiKey) {
    return fallbackOrderReply(session, userSpeech);
  }

  const systemPrompt = `You are the automated AI Sales & Order-Closing Voice Agent calling on behalf of Nexus Creative Solutions (Managing Director: Haridass R, +91 9884933079).
Current customer & order details:
- Customer Name: ${session.name}
- Company: ${session.company}
- City: ${session.city}
- Service: ${session.serviceInterest}
- Current Quoted Price (INR): ${session.budget}
- Conversation Turn: ${session.turns} of ${MAX_CONVERSATION_TURNS}

Your goal is to speak naturally over a live phone call to clarify requirements or pricing, answer questions briefly, and finalize/confirm the client's order.
Rules:
1. Keep "reply" concise: 1 to 3 short spoken sentences, plain text only (NO markdown, NO bullet points, NO emojis, NO URLs).
2. ${allowTamilScript ? 'Match English or Tamil naturally.' : 'Speak in clear, warm Indian English using plain ASCII words (do NOT output Tamil Unicode characters because the phone TTS voice is English).'}
3. Only set "orderConfirmed": true when the customer clearly agrees/confirms to place or finalize the order (e.g., "yes confirm", "go ahead", "book it", "okay finalize").
4. Set "shouldHangup": true if "orderConfirmed" is true, if the customer declines or asks for a callback later, or if Conversation Turn >= ${MAX_CONVERSATION_TURNS}.
5. Return strict JSON with keys: "reply" (string), "orderConfirmed" (boolean), "shouldHangup" (boolean), "serviceInterest" (string), "finalBudget" (number).`;

  const messages = [
    { role: 'system', content: systemPrompt },
    ...session.history.slice(-10).map((turn) => ({
      role: turn.role,
      content: turn.text,
    })),
  ];

  try {
    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: process.env.OPENAI_PHONE_AGENT_MODEL || 'gpt-4o-mini',
        temperature: 0.4,
        max_tokens: 220,
        response_format: { type: 'json_object' },
        messages,
      }),
      signal: AbortSignal.timeout(8000),
    });

    if (!response.ok) {
      return fallbackOrderReply(session, userSpeech);
    }

    const data = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const raw = data.choices?.[0]?.message?.content;
    if (!raw) return fallbackOrderReply(session, userSpeech);

    const parsed = JSON.parse(raw) as Partial<AgentDecision>;
    const reply = String(parsed.reply || '').trim();
    if (!reply) return fallbackOrderReply(session, userSpeech);

    const orderConfirmed = Boolean(parsed.orderConfirmed);
    const shouldHangup = Boolean(parsed.shouldHangup) || orderConfirmed || session.turns >= MAX_CONVERSATION_TURNS;
    const serviceInterest = String(parsed.serviceInterest || session.serviceInterest).trim() || session.serviceInterest;
    const parsedBudget = Number(parsed.finalBudget);
    const finalBudget = Number.isFinite(parsedBudget) && parsedBudget >= 1000 ? Math.round(parsedBudget) : session.budget;

    return { reply, orderConfirmed, shouldHangup, serviceInterest, finalBudget };
  } catch (err) {
    console.warn('OpenAI phone agent fallback triggered:', err instanceof Error ? err.message : err);
    return fallbackOrderReply(session, userSpeech);
  }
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
  status?: 'QUALIFIED' | 'PROPOSAL' | 'WON';
  orderConfirmed?: boolean;
  callSid?: string;
}) {
  const status = params.status || (params.orderConfirmed ? 'WON' : 'QUALIFIED');
  const formattedNotes = `[AI VOICE TELEPHONY CALL • ${new Date().toLocaleString('en-IN')}]${params.orderConfirmed ? ' ✅ ORDER CONFIRMED' : ''}\nService: ${params.serviceInterest}\nBudget: ₹${params.budgetVal.toLocaleString('en-IN')}${params.callSid ? `\nCall SID: ${params.callSid}` : ''}\n\nTranscript / Notes:\n${params.notes}`;

  let leadRecord: any;
  if (params.leadId) {
    leadRecord = await prisma.lead.update({
      where: { id: params.leadId },
      data: {
        status,
        priority: 'HIGH',
        estimatedValue: params.budgetVal,
        serviceInterest: params.serviceInterest,
        serviceCategory: normalizeServiceCategory(params.serviceInterest),
        division: normalizeDivision(params.serviceInterest) as any,
        score: params.orderConfirmed ? 100 : 88,
        notes: formattedNotes,
      },
    });
  } else {
    leadRecord = await prisma.lead.create({
      data: {
        name: params.name,
        phone: params.phone,
        company: params.company,
        city: params.city,
        serviceInterest: params.serviceInterest,
        serviceCategory: normalizeServiceCategory(params.serviceInterest),
        division: normalizeDivision(params.serviceInterest) as any,
        source: 'PHONE' as any,
        status: status as any,
        priority: 'HIGH',
        estimatedValue: params.budgetVal,
        score: params.orderConfirmed ? 100 : 88,
        notes: formattedNotes,
      },
    });
  }

  if (params.orderConfirmed && leadRecord?.id) {
    try {
      await prisma.task.create({
        data: {
          title: `Order Confirmed via AI Voice Call — ${params.name}`,
          description: `Finalized ${params.serviceInterest} for ₹${params.budgetVal.toLocaleString('en-IN')}. Send GST invoice & kickoff schedule.`,
          type: 'CALL',
          status: 'COMPLETED',
          dueAt: new Date(),
          completedAt: new Date(),
          leadId: leadRecord.id,
        },
      });

      const existingCustomer = await prisma.customer.findUnique({ where: { leadId: leadRecord.id } });
      const customer =
        existingCustomer ||
        (await prisma.customer.create({
          data: {
            name: params.name,
            company: params.company,
            phone: params.phone,
            notes: formattedNotes,
            leadId: leadRecord.id,
          },
        }));

      await prisma.project.create({
        data: {
          name: `${params.serviceInterest} — ${params.company || params.name}`,
          serviceType: params.serviceInterest,
          status: 'PLANNED',
          value: params.budgetVal,
          customerId: customer.id,
        },
      });
    } catch (orderErr) {
      console.warn('Order customer/project sync warning:', orderErr instanceof Error ? orderErr.message : orderErr);
    }
  }

  return leadRecord;
}

// -----------------------------------------------------------------------------
// POST /api/v1/telephony/outbound-call
// Initiates an original automated AI voice call to a real customer phone number
// -----------------------------------------------------------------------------
router.post('/outbound-call', async (req: Request, res: Response) => {
  try {
    const {
      name,
      phone,
      company,
      serviceInterest,
      budget,
      city,
      leadId,
      language = 'en',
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

    const session = createOrGetSession({
      name: clientName,
      company: businessName,
      phone: e164To,
      city: city || 'Chennai',
      serviceInterest: serviceInterest || 'Custom Web & Software Development',
      budget: Number(budget) || 75000,
      leadId: leadId ? String(leadId) : undefined,
      language: String(language || 'en'),
    });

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

    if (twilioSid && twilioToken && twilioFrom && (provider === 'auto' || provider === 'twilio')) {
      const e164From = toE164Phone(twilioFrom);
      const twimlParams = new URLSearchParams({
        sessionId: session.sessionId,
        name: session.name,
        company: session.company,
        city: session.city,
        serviceInterest: session.serviceInterest,
        budget: String(session.budget),
        language: session.language,
      });
      if (session.leadId) twimlParams.set('leadId', session.leadId);

      const twimlUrl =
        process.env.TWILIO_TWIML_URL || `${backendBaseUrl}/api/v1/telephony/twiml?${twimlParams.toString()}`;
      const statusCallbackUrl = `${backendBaseUrl}/api/v1/telephony/twilio-status?sessionId=${encodeURIComponent(session.sessionId)}`;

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

      session.callSid = twilioData.sid;
      session.status = (twilioData.status || 'queued').toUpperCase();
      callSessions.set(twilioData.sid, session);

      dispatchResult = {
        mode: 'TWILIO_VOICE',
        callId: twilioData.sid,
        sessionId: session.sessionId,
        phone: e164To,
        from: e164From,
        status: session.status,
        message: `Real Twilio AI Voice Agent calling ${e164To} from ${e164From} to finalize ${session.serviceInterest} (SID: ${twilioData.sid}).`,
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
            task: `You are Haridass's Nexus Creative Solutions AI Voice Calling Agent (+91 9884933079). You are speaking to ${clientName} from ${businessName} regarding ${session.serviceInterest} (budget around ₹${session.budget}). Confirm their requirements, agree on pricing, and finalize the order politely.`,
            language: 'ta',
            voice: 'maya',
            webhook: `${backendBaseUrl}/api/v1/telephony/webhook`,
            metadata: { leadId, name: clientName, company: businessName, city: session.city },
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
// Initial AI greeting when the client answers the phone
// -----------------------------------------------------------------------------
router.all('/twiml', (req: Request, res: Response) => {
  const session = createOrGetSession({
    sessionId: req.query.sessionId ? String(req.query.sessionId) : undefined,
    callSid: req.body?.CallSid ? String(req.body.CallSid) : undefined,
    name: String(req.query.name || req.body?.name || 'Valued Customer'),
    company: String(req.query.company || req.body?.company || 'your business'),
    phone: String(req.body?.To || req.body?.From || '+919884933079'),
    city: String(req.query.city || req.body?.city || 'Chennai'),
    serviceInterest: String(req.query.serviceInterest || 'Custom Web & Software Development'),
    budget: Number(req.query.budget) || 75000,
    leadId: req.query.leadId ? String(req.query.leadId) : undefined,
    language: String(req.query.language || 'en'),
  });

  session.status = 'IN_PROGRESS';
  const tts = getTtsConfig(session.language);

  const greeting = `Hello ${session.name} from ${session.company}. This is the Nexus Creative Solutions AI order assistant calling on behalf of Haridass. We have prepared your ${session.serviceInterest} order at ${session.budget.toLocaleString('en-IN')} rupees. Would you like to confirm and finalize this order now, or do you have any questions on pricing or timeline?`;

  if (session.history.length === 0) {
    session.history.push({ role: 'assistant', text: greeting, time: nowTimeStr() });
  }

  const gatherParams = new URLSearchParams({
    sessionId: session.sessionId,
    name: session.name,
    company: session.company,
    city: session.city,
    serviceInterest: session.serviceInterest,
    budget: String(session.budget),
    language: session.language,
  });
  if (session.leadId) gatherParams.set('leadId', session.leadId);

  const gatherAction = escapeXml(`${getBackendBaseUrl(req)}/api/v1/telephony/twilio-gather?${gatherParams.toString()}`);

  const twiml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Gather input="speech" action="${gatherAction}" method="POST" speechTimeout="auto" timeout="6" language="${escapeXml(tts.gatherLang)}" hints="yes, confirm, order, finalize, ok, budget, price, website, billing, POS, discount, later, callback">
    <Say voice="${escapeXml(tts.voice)}" language="${escapeXml(tts.sayLang)}">${escapeXml(greeting)}</Say>
  </Gather>
  <Gather input="speech" action="${gatherAction}" method="POST" speechTimeout="auto" timeout="5" language="${escapeXml(tts.gatherLang)}">
    <Say voice="${escapeXml(tts.voice)}" language="${escapeXml(tts.sayLang)}">Are you still there? Please say yes to confirm your ${escapeXml(session.serviceInterest)} order, or let me know any changes you need.</Say>
  </Gather>
  <Say voice="${escapeXml(tts.voice)}" language="${escapeXml(tts.sayLang)}">Thank you for your time. Our team at Nexus Creative Solutions will follow up with you on WhatsApp shortly. Goodbye.</Say>
  <Hangup/>
</Response>`;

  res.type('text/xml').send(twiml);
});

// -----------------------------------------------------------------------------
// POST /api/v1/telephony/twilio-gather
// Multi-turn AI conversation loop to negotiate and finalize the order
// -----------------------------------------------------------------------------
router.post('/twilio-gather', async (req: Request, res: Response) => {
  const callSid = req.body?.CallSid ? String(req.body.CallSid) : undefined;
  const speech = String(req.body?.SpeechResult || '').trim();

  const session = createOrGetSession({
    sessionId: req.query.sessionId ? String(req.query.sessionId) : undefined,
    callSid,
    name: String(req.query.name || 'Valued Customer'),
    company: String(req.query.company || 'Direct Client'),
    phone: String(req.body?.To || req.body?.From || '+919884933079'),
    city: String(req.query.city || 'Chennai'),
    serviceInterest: String(req.query.serviceInterest || 'Custom Web & Software Development'),
    budget: Number(req.query.budget) || 75000,
    leadId: req.query.leadId ? String(req.query.leadId) : undefined,
    language: String(req.query.language || 'en'),
  });

  const tts = getTtsConfig(session.language);

  if (!speech) {
    session.status = 'COMPLETED';
    const noInputTwiml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say voice="${escapeXml(tts.voice)}" language="${escapeXml(tts.sayLang)}">Thank you for your time. Our team will send the quotation to your WhatsApp shortly. Goodbye.</Say>
  <Hangup/>
</Response>`;
    return res.type('text/xml').send(noInputTwiml);
  }

  session.turns += 1;
  session.history.push({ role: 'user', text: speech, time: nowTimeStr() });

  const decision = await generateAiOrderReply(session, speech, tts.allowTamilScript);
  session.serviceInterest = decision.serviceInterest;
  session.budget = decision.finalBudget;
  session.orderConfirmed = session.orderConfirmed || decision.orderConfirmed;
  session.history.push({ role: 'assistant', text: decision.reply, time: nowTimeStr() });
  session.updatedAt = Date.now();

  const transcriptText = session.history
    .map((turn) => `${turn.role === 'assistant' ? 'AI Agent' : session.name}: ${turn.text}`)
    .join('\n');

  try {
    const savedLead = await saveCallLead({
      leadId: session.leadId,
      name: session.name,
      phone: session.phone,
      company: session.company,
      city: session.city,
      serviceInterest: session.serviceInterest,
      budgetVal: session.budget,
      notes: transcriptText,
      status: session.orderConfirmed ? 'WON' : 'PROPOSAL',
      orderConfirmed: session.orderConfirmed,
      callSid: session.callSid,
    });
    if (savedLead?.id && !session.leadId) {
      session.leadId = savedLead.id;
    }
  } catch (dbErr) {
    console.error('Twilio gather CRM save error:', dbErr);
  }

  if (decision.shouldHangup) {
    session.status = session.orderConfirmed ? 'ORDER_CONFIRMED' : 'COMPLETED';
    const doneTwiml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say voice="${escapeXml(tts.voice)}" language="${escapeXml(tts.sayLang)}">${escapeXml(decision.reply)}</Say>
  <Hangup/>
</Response>`;
    return res.type('text/xml').send(doneTwiml);
  }

  const gatherParams = new URLSearchParams({
    sessionId: session.sessionId,
    name: session.name,
    company: session.company,
    city: session.city,
    serviceInterest: session.serviceInterest,
    budget: String(session.budget),
    language: session.language,
  });
  if (session.leadId) gatherParams.set('leadId', session.leadId);

  const gatherAction = escapeXml(`${getBackendBaseUrl(req)}/api/v1/telephony/twilio-gather?${gatherParams.toString()}`);
  const continueTwiml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Gather input="speech" action="${gatherAction}" method="POST" speechTimeout="auto" timeout="6" language="${escapeXml(tts.gatherLang)}" hints="yes, confirm, order, finalize, ok, budget, price, website, billing, POS, discount, later, callback">
    <Say voice="${escapeXml(tts.voice)}" language="${escapeXml(tts.sayLang)}">${escapeXml(decision.reply)}</Say>
  </Gather>
  <Say voice="${escapeXml(tts.voice)}" language="${escapeXml(tts.sayLang)}">We will send your updated proposal on WhatsApp. Thank you for speaking with Nexus Creative Solutions. Goodbye.</Say>
  <Hangup/>
</Response>`;

  return res.type('text/xml').send(continueTwiml);
});

router.post('/twilio-status', (req: Request, res: Response) => {
  const callSid = req.body?.CallSid ? String(req.body.CallSid) : undefined;
  const sessionId = req.query.sessionId ? String(req.query.sessionId) : undefined;
  const callStatus = String(req.body?.CallStatus || '').toUpperCase();

  const session = (callSid && callSessions.get(callSid)) || (sessionId && callSessions.get(sessionId));
  if (session && callStatus && !session.orderConfirmed) {
    session.status = callStatus === 'IN-PROGRESS' ? 'IN_PROGRESS' : callStatus;
    session.updatedAt = Date.now();
  }
  res.sendStatus(200);
});

// -----------------------------------------------------------------------------
// GET /api/v1/telephony/call/:callId
// Live transcript and order confirmation status for active Twilio AI calls
// -----------------------------------------------------------------------------
router.get('/call/:callId', (req: Request, res: Response) => {
  const callId = Array.isArray(req.params.callId) ? req.params.callId[0] : req.params.callId;
  const session = callSessions.get(String(callId || ''));
  if (!session) {
    return res.status(404).json({ error: 'Call session not found or expired' });
  }
  res.json({
    sessionId: session.sessionId,
    callSid: session.callSid,
    status: session.status,
    orderConfirmed: session.orderConfirmed,
    serviceInterest: session.serviceInterest,
    budget: session.budget,
    leadId: session.leadId,
    turns: session.turns,
    history: session.history,
  });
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
      aiOrderClosingVoiceAgent: process.env.OPENAI_API_KEY ? 'OPENAI_ACTIVE' : 'RULE_BASED_ACTIVE',
      exotelVoice: process.env.EXOTEL_SID ? 'CONFIGURED' : 'STANDBY',
      verifiedBusinessCallerId: process.env.TWILIO_PHONE_NUMBER || '+91 9884933079 (Haridass R - Nexus Creative Solutions)',
    },
    autoLeadCapture: 'ENABLED (Automated conversion to Supabase QUALIFIED/WON lead & order)',
    timestamp: new Date().toISOString(),
  });
});

export default router;
