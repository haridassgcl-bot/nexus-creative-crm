import { prisma } from '../db';
import { sendWhatsAppMessage, isWhatsAppConfigured } from './whatsapp';
import { sendGmailFollowUp } from './gmail';

const FOLLOW_UP_DAYS = [1, 3, 5] as const;

function buildFollowUpContent(lead: { name: string; serviceInterest?: string | null; company?: string | null }, dayNumber: number) {
  const service = lead.serviceInterest || 'Digital & Software Solutions';
  const greeting = `Vanakkam ${lead.name}!`;

  if (dayNumber === 1) {
    return {
      subject: `Nexus Creative: Quick follow-up on your ${service} enquiry`,
      whatsapp: `${greeting} Thank you for connecting with Nexus Creative regarding ${service}. Would you like a quick demo or pricing estimate today? Reply STOP to opt out.`,
      email: `Hello ${lead.name},\n\nThank you for your interest in ${service} with Nexus Creative.\n\nWe would love to understand your exact requirements and share a tailored proposal. Let us know a convenient time for a quick 10-minute call.\n\nBest regards,\nNexus Creative Team`,
    };
  }
  if (dayNumber === 3) {
    return {
      subject: `Day 3 Check-in: ${service} proposal & timeline`,
      whatsapp: `${greeting} Checking in from Nexus Creative on your ${service} requirement. We have ready templates and fast delivery options available. Shall we share a quotation?`,
      email: `Hello ${lead.name},\n\nJust following up on your ${service} enquiry. We can prepare a custom quotation and implementation timeline for ${lead.company || 'your business'}.\n\nReply to this email or WhatsApp us to proceed.\n\nBest regards,\nNexus Creative Team`,
    };
  }
  return {
    subject: `Final follow-up: ${service} consultation with Nexus Creative`,
    whatsapp: `${greeting} Final reminder from Nexus Creative regarding ${service}. Whenever you're ready to get started, just reply here and our team will assist you right away!`,
    email: `Hello ${lead.name},\n\nThis is a gentle final follow-up regarding ${service}. If your project timeline has shifted, no worries—feel free to reach out whenever you are ready.\n\nBest regards,\nNexus Creative Team`,
  };
}

/**
 * Schedule Day 1, Day 3, and Day 5 follow-up sequences for a lead,
 * respecting consent flags and WON/LOST status.
 */
export async function scheduleDay135FollowUps(leadId: string) {
  const lead = await prisma.lead.findUnique({ where: { id: leadId } });
  if (!lead) return { scheduled: 0, reason: 'Lead not found' };

  if (lead.status === 'WON' || lead.status === 'LOST') {
    return { scheduled: 0, reason: `Lead status is ${lead.status}` };
  }
  if (lead.doNotContact) {
    return { scheduled: 0, reason: 'Customer has Do-Not-Contact enabled' };
  }

  const channel: 'WHATSAPP' | 'GMAIL' | null =
    lead.phone && lead.whatsappOptIn
      ? 'WHATSAPP'
      : lead.email && lead.emailOptIn
      ? 'GMAIL'
      : null;

  if (!channel) {
    return { scheduled: 0, reason: 'No consented contact channel available' };
  }

  let scheduled = 0;
  const now = Date.now();

  for (const dayNumber of FOLLOW_UP_DAYS) {
    const scheduledFor = new Date(now + dayNumber * 24 * 60 * 60 * 1000);
    try {
      await prisma.followUpSequence.upsert({
        where: {
          leadId_dayNumber_channel: {
            leadId: lead.id,
            dayNumber,
            channel,
          },
        },
        create: {
          leadId: lead.id,
          dayNumber,
          channel,
          status: 'SCHEDULED',
          scheduledFor,
        },
        update: {}, // Do not overwrite if already scheduled/sent/cancelled
      });
      scheduled++;
    } catch {
      // Ignore duplicate race
    }
  }

  if (scheduled > 0) {
    const day1Date = new Date(now + 24 * 60 * 60 * 1000);
    await prisma.lead.update({
      where: { id: lead.id },
      data: { nextFollowUp: lead.nextFollowUp || day1Date },
    }).catch(() => undefined);

    await prisma.communicationLog.create({
      data: {
        leadId: lead.id,
        channel: 'SYSTEM',
        direction: 'OUTBOUND',
        recipient: lead.phone || lead.email || lead.name,
        message: `Scheduled Day 1, Day 3, and Day 5 automated follow-ups via ${channel}.`,
        status: 'SENT',
      },
    }).catch(() => undefined);
  }

  return { scheduled, channel };
}

/**
 * Automatically cancel all pending SCHEDULED follow-ups for a lead
 * (e.g. when Lead becomes WON, LOST, opts out, or replies).
 */
export async function cancelFollowUpsForLead(leadId: string, reason: string) {
  const result = await prisma.followUpSequence.updateMany({
    where: {
      leadId,
      status: 'SCHEDULED',
    },
    data: {
      status: 'CANCELLED',
      cancelledAt: new Date(),
      cancelReason: reason,
    },
  });

  // Also cancel open AI-scheduled tasks for this lead
  await prisma.task.updateMany({
    where: {
      leadId,
      status: 'OPEN',
      title: { startsWith: 'AI Automated Follow-up' },
    },
    data: { status: 'CANCELLED' },
  }).catch(() => undefined);

  if (result.count > 0) {
    await prisma.communicationLog.create({
      data: {
        leadId,
        channel: 'SYSTEM',
        direction: 'OUTBOUND',
        message: `Auto-cancelled ${result.count} pending follow-up(s): ${reason}`,
        status: 'CANCELLED',
      },
    }).catch(() => undefined);
  }

  return result.count;
}

/**
 * Process all due SCHEDULED follow-ups whose scheduledFor <= now.
 */
export async function processDueFollowUps() {
  const now = new Date();
  const dueItems = await prisma.followUpSequence.findMany({
    where: {
      status: 'SCHEDULED',
      scheduledFor: { lte: now },
    },
    include: { lead: true },
    take: 25,
    orderBy: { scheduledFor: 'asc' },
  });

  let sent = 0;
  let cancelled = 0;
  let failed = 0;

  for (const seq of dueItems) {
    const lead = seq.lead;

    // Safeguard 1: Auto-cancel WON or LOST leads
    if (lead.status === 'WON' || lead.status === 'LOST') {
      await cancelFollowUpsForLead(lead.id, `Lead automatically closed (${lead.status})`);
      cancelled++;
      continue;
    }

    // Safeguard 2: Respect customer consent & Do Not Contact
    if (
      lead.doNotContact ||
      (seq.channel === 'WHATSAPP' && !lead.whatsappOptIn) ||
      (seq.channel === 'GMAIL' && !lead.emailOptIn)
    ) {
      await prisma.followUpSequence.update({
        where: { id: seq.id },
        data: {
          status: 'CANCELLED',
          cancelledAt: new Date(),
          cancelReason: 'Customer consent disabled / opted out',
        },
      });
      cancelled++;
      continue;
    }

    const content = buildFollowUpContent(lead, seq.dayNumber);

    try {
      if (seq.channel === 'WHATSAPP') {
        if (!lead.phone) throw new Error('Lead has no phone number');
        if (!isWhatsAppConfigured()) {
          throw new Error('WhatsApp Cloud API credentials not configured');
        }
        await sendWhatsAppMessage({
          to: lead.phone,
          text: content.whatsapp,
          leadId: lead.id,
        });
      } else if (seq.channel === 'GMAIL') {
        if (!lead.email) throw new Error('Lead has no email address');
        await sendGmailFollowUp({
          to: lead.email,
          subject: content.subject,
          bodyText: content.email,
          leadId: lead.id,
        });
      }

      await prisma.followUpSequence.update({
        where: { id: seq.id },
        data: {
          status: 'SENT',
          sentAt: new Date(),
          errorMessage: null,
        },
      });
      sent++;
    } catch (err: any) {
      const nextRetry = seq.retryCount + 1;
      const errMsg = err?.message || 'Dispatch failed';
      await prisma.followUpSequence.update({
        where: { id: seq.id },
        data: {
          status: nextRetry >= 3 ? 'FAILED' : 'SCHEDULED',
          retryCount: nextRetry,
          errorMessage: errMsg,
          // Retry in 30 minutes if under max retries
          ...(nextRetry < 3 ? { scheduledFor: new Date(Date.now() + 30 * 60 * 1000) } : {}),
        },
      });
      failed++;
    }
  }

  return { checked: dueItems.length, sent, cancelled, failed };
}

let workerHandle: NodeJS.Timeout | null = null;

export function startFollowUpWorker() {
  if (workerHandle || process.env.AUTOMATION_WORKER_ENABLED === 'false') return;
  workerHandle = setInterval(() => {
    void processDueFollowUps().catch((err) => {
      console.error('[FollowUpWorker] Error processing due follow-ups:', err?.message || err);
    });
  }, 60_000);
  console.log('[FollowUpWorker] Day 1/3/5 background scheduler active (60s interval).');
}
