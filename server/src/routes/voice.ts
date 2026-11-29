import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../db';
import { normalizeDivision, normalizeServiceCategory } from './leads';

const router = Router();

const voiceInstructions = `You are the NEXUS CREATIVE customer and sales voice assistant. Speak naturally and politely in Tamil, English, or a natural mix, matching the caller's language. You help customers understand website development, branding/UI/UX, digital marketing/SEO, network infrastructure/security, billing/POS SaaS, cloud/DevOps, and annual maintenance. Ask one question at a time. Never invent prices, commitments, availability, or customer details. Collect a person's name and at least one contact method before creating a lead. Confirm important details aloud before using a CRM tool. Only schedule a follow-up after the user confirms the date and time. Never claim a lead or task was saved until the tool confirms success. If the caller asks for a human, say that the Nexus Creative team will follow up. Do not claim to place phone calls; this is a browser voice session.`;

const crmTools = [
  {
    type: 'function',
    name: 'create_lead',
    description: 'Create a new prospect in the Nexus Creative CRM after confirming their details.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        name: { type: 'string', description: 'Customer or contact name' },
        phone: { type: 'string', description: 'Phone number, if provided' },
        email: { type: 'string', description: 'Email address, if provided' },
        company: { type: 'string', description: 'Company or business name, if provided' },
        city: { type: 'string', description: 'City, if provided' },
        serviceInterest: { type: 'string', description: 'Service the prospect is interested in' },
        budget: { type: 'number', description: 'Budget in INR, only if explicitly provided' },
        notes: { type: 'string', description: 'Short conversation notes' }
      },
      required: ['name']
    }
  },
  {
    type: 'function',
    name: 'schedule_followup',
    description: 'Schedule a CRM follow-up task after the customer confirms the exact date and time.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        leadId: { type: 'string', description: 'Existing CRM lead ID, if known' },
        title: { type: 'string', description: 'Short follow-up task title' },
        description: { type: 'string', description: 'Follow-up context' },
        dueAt: { type: 'string', description: 'ISO 8601 date and time with timezone offset' }
      },
      required: ['title', 'dueAt']
    }
  },
  {
    type: 'function',
    name: 'save_call_summary',
    description: 'Save a completed voice conversation summary in CRM task history. Use only after the conversation has ended or the user asks to save it.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        leadId: { type: 'string', description: 'Related CRM lead ID, if known' },
        summary: { type: 'string', description: 'Concise call summary' },
        outcome: { type: 'string', description: 'Outcome or next step' }
      },
      required: ['summary']
    }
  }
];

router.post('/session', async (_req: Request, res: Response) => {
  const apiKey = (process.env.OPENAI_API_KEY || '').trim();
  if (!apiKey) {
    return res.status(503).json({ error: 'Voice agent is not configured yet. Add OPENAI_API_KEY to the Render service environment.' });
  }

  try {
    // gpt-realtime-2.1 is the current GA model; override with OPENAI_REALTIME_MODEL env var if needed.
    const model = (process.env.OPENAI_REALTIME_MODEL || 'gpt-realtime-2.1').trim();
    const voice = (process.env.OPENAI_REALTIME_VOICE || 'alloy').trim();
    console.log(`[Voice] Creating Realtime session: model=${model} voice=${voice}`);
    const response = await fetch('https://api.openai.com/v1/realtime/client_secrets', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'OpenAI-Safety-Identifier': `nexus-crm-user-${String(_req.user?.id || 'unknown').slice(0, 96)}`
      },
      body: JSON.stringify({
        expires_after: { anchor: 'created_at', seconds: 600 },
        session: {
          type: 'realtime',
          model,
          instructions: voiceInstructions,
          tools: crmTools,
          tool_choice: 'auto',
          input_audio_transcription: { model: 'whisper-1' },
          turn_detection: { type: 'server_vad' },
          voice
        }
      })
    });

    const payload = await response.json() as { value?: string; expires_at?: number; session?: { id?: string }; error?: { message?: string; code?: string } };
    if (!response.ok || !payload.value) {
      console.error('[Voice] Realtime session creation failed (HTTP', response.status, '):', JSON.stringify(payload.error || payload).slice(0, 400));
      const code = payload.error?.code;
      const hint =
        code === 'invalid_api_key'
          ? 'OPENAI_API_KEY on Render is invalid or revoked. Generate a new sk-proj-... key in OpenAI and update Render.'
          : code === 'insufficient_quota'
          ? 'OpenAI account has insufficient quota/billing credits for Realtime API.'
          : code === 'model_not_found'
          ? `OpenAI Realtime model "${model}" is unavailable on this key/project.`
          : 'Could not start the AI voice session. Check the OpenAI API configuration.';
      return res.status(502).json({ error: hint, code });
    }

    return res.json({ clientSecret: payload.value, expiresAt: payload.expires_at, sessionId: payload.session?.id, model, voice });
  } catch (error) {
    console.error('[Voice] Session error:', error);
    return res.status(502).json({ error: 'Voice session service is temporarily unavailable.' });
  }
});

const actionSchema = z.discriminatedUnion('toolName', [
  z.object({
    toolName: z.literal('create_lead'),
    arguments: z.object({
      name: z.string().trim().min(2).max(120),
      phone: z.string().trim().max(40).optional(),
      email: z.string().trim().email().optional().or(z.literal('')),
      company: z.string().trim().max(160).optional(),
      city: z.string().trim().max(100).optional(),
      serviceInterest: z.string().trim().max(200).optional(),
      budget: z.number().nonnegative().max(100000000).optional(),
      notes: z.string().max(4000).optional()
    }).refine((v) => Boolean(v.phone || v.email), { message: 'A phone number or email is required to create a lead.' })
  }),
  z.object({
    toolName: z.literal('schedule_followup'),
    arguments: z.object({
      leadId: z.string().optional(),
      title: z.string().trim().min(2).max(180),
      description: z.string().max(2000).optional(),
      dueAt: z.string().datetime({ offset: true })
    })
  }),
  z.object({
    toolName: z.literal('save_call_summary'),
    arguments: z.object({
      leadId: z.string().optional(),
      summary: z.string().trim().min(5).max(4000),
      outcome: z.string().max(1000).optional()
    })
  })
]);

router.post('/actions', async (req: Request, res: Response) => {
  const parsed = actionSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

  try {
    const { toolName, arguments: args } = parsed.data;
    if (toolName === 'create_lead') {
      const serviceInterest = args.serviceInterest || 'Voice inquiry';
      const lead = await prisma.lead.create({
        data: {
          name: args.name,
          phone: args.phone || undefined,
          email: args.email || undefined,
          company: args.company || undefined,
          city: args.city || undefined,
          serviceInterest,
          serviceCategory: normalizeServiceCategory(serviceInterest),
          division: normalizeDivision(serviceInterest) as any,
          source: 'PHONE',
          status: 'NEW',
          estimatedValue: args.budget,
          score: 50,
          priority: 'MEDIUM',
          notes: args.notes ? `[AI Voice Assistant]\n${args.notes}` : '[AI Voice Assistant] Lead captured during browser voice session.',
          createdById: req.user!.id
        }
      });
      return res.status(201).json({ success: true, leadId: lead.id, name: lead.name, message: 'Lead saved successfully.' });
    }

    if (toolName === 'schedule_followup') {
      if (args.leadId) {
        const exists = await prisma.lead.findUnique({ where: { id: args.leadId }, select: { id: true } });
        if (!exists) return res.status(404).json({ error: 'Lead not found.' });
      }
      const task = await prisma.task.create({
        data: {
          title: args.title,
          description: args.description,
          type: 'CALL',
          status: 'OPEN',
          dueAt: new Date(args.dueAt),
          leadId: args.leadId,
          assigneeId: req.user!.id
        }
      });
      return res.status(201).json({ success: true, taskId: task.id, dueAt: task.dueAt, message: 'Follow-up scheduled successfully.' });
    }

    if (args.leadId) {
      await prisma.lead.update({
        where: { id: args.leadId },
        data: { notes: `[AI Voice Call Summary • ${new Date().toLocaleString('en-IN')}]\n${args.summary}${args.outcome ? `\nOutcome: ${args.outcome}` : ''}` }
      });
    }
    const history = await prisma.task.create({
      data: {
        title: 'AI voice call summary',
        description: `${args.summary}${args.outcome ? `\nOutcome: ${args.outcome}` : ''}`,
        type: 'CALL',
        status: 'COMPLETED',
        dueAt: new Date(),
        completedAt: new Date(),
        leadId: args.leadId,
        assigneeId: req.user!.id
      }
    });
    return res.status(201).json({ success: true, historyId: history.id, message: 'Call summary saved to CRM history.' });
  } catch (error) {
    console.error('[Voice] CRM action failed:', error);
    return res.status(500).json({ error: 'CRM voice action failed.' });
  }
});

export default router;
