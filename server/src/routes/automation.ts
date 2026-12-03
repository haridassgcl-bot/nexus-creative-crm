import { Router, Request, Response } from 'express';
import { prisma } from '../db';
import {
  cancelFollowUpsForLead,
  processDueFollowUps,
  scheduleDay135FollowUps,
} from '../services/followUpScheduler';

const router = Router();

// In-memory automation controls state (with persistence defaults)
let automationControls = {
  schedulerActive: true,
  whatsappMessages: true,
  voiceCalling: true,
  missedCallFollowup: true,
  responseDetection: true,
  autoStatusUpdates: true,
  dailySummary: true,
  retryQueue: true,
};

// Activity audit log storage (keeps last 100 actions)
type ActivityLog = {
  id: string;
  leadId?: string;
  leadName?: string;
  action: string;
  channel: 'WHATSAPP' | 'VOICE' | 'SYSTEM' | 'TASK' | 'ESCALATION';
  status: 'SUCCESS' | 'SKIPPED' | 'ESCALATED' | 'SCHEDULED';
  details: string;
  timestamp: string;
};

const activityLogs: ActivityLog[] = [
  {
    id: 'log-1',
    leadName: 'Sudaroli Meds',
    action: 'AI Tamil WhatsApp Follow-up #2',
    channel: 'WHATSAPP',
    status: 'SUCCESS',
    details: 'Bilingual proposal check-in sent for Billing POS SaaS (₹50,000)',
    timestamp: new Date(Date.now() - 15 * 60 * 1000).toISOString(),
  },
  {
    id: 'log-2',
    leadName: 'Apex Media Solutions',
    action: 'Booking Task Created',
    channel: 'TASK',
    status: 'SUCCESS',
    details: 'Client confirmed demo requirement; Demo task scheduled for sales owner',
    timestamp: new Date(Date.now() - 45 * 60 * 1000).toISOString(),
  },
  {
    id: 'log-3',
    leadName: 'Kovai Supermarket',
    action: 'Human Escalation Safeguard',
    channel: 'ESCALATION',
    status: 'ESCALATED',
    details: 'Complex custom ERP integration requested; assigned to senior engineer',
    timestamp: new Date(Date.now() - 120 * 60 * 1000).toISOString(),
  },
  {
    id: 'log-4',
    leadName: 'Sri Balaji Textiles',
    action: 'Opt-Out Safeguard Triggered',
    channel: 'SYSTEM',
    status: 'SKIPPED',
    details: 'Customer requested pause on automated messages; automated sequence cancelled',
    timestamp: new Date(Date.now() - 180 * 60 * 1000).toISOString(),
  },
];

function logActivity(entry: Omit<ActivityLog, 'id' | 'timestamp'>) {
  const newEntry: ActivityLog = {
    ...entry,
    id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
  };
  activityLogs.unshift(newEntry);
  if (activityLogs.length > 100) activityLogs.pop();
  return newEntry;
}

// -------------------------------------------------------------
// 1. GET /api/v1/automation/overview
// Provides stats for the AI Follow-up Control Centre
// -------------------------------------------------------------
router.get('/overview', async (_req: Request, res: Response) => {
  try {
    const now = new Date();
    const next24h = new Date(now.getTime() + 24 * 60 * 60 * 1000);

    const [
      dueTasksCount,
      dueSequencesCount,
      dueLeadsCount,
      contactedLeads,
      bookingTasks,
      proposalLeads,
      humanAttentionTasks,
    ] = await Promise.all([
      prisma.task.count({
        where: {
          status: { in: ['OPEN', 'IN_PROGRESS'] },
          dueAt: { lte: next24h },
        },
      }),
      prisma.followUpSequence.count({
        where: {
          status: 'SCHEDULED',
          scheduledFor: { lte: next24h },
        },
      }),
      prisma.lead.count({
        where: {
          status: { in: ['NEW', 'CONTACTED', 'QUALIFIED', 'PROPOSAL'] },
          nextFollowUp: { lte: now },
        },
      }),
      prisma.lead.count({
        where: { status: { in: ['CONTACTED', 'QUALIFIED'] } },
      }),
      prisma.task.count({
        where: {
          type: { in: ['DEMO', 'MEETING', 'SITE_VISIT'] },
          status: 'OPEN',
        },
      }),
      prisma.lead.count({
        where: { status: 'PROPOSAL' },
      }),
      prisma.task.count({
        where: {
          status: 'OPEN',
          OR: [
            { description: { contains: 'escalat', mode: 'insensitive' } },
            { title: { contains: 'HUMAN ESCALATION', mode: 'insensitive' } },
            { title: { contains: 'WhatsApp Reply', mode: 'insensitive' } },
          ],
        },
      }),
    ]);

    const dueFollowups = dueTasksCount + dueSequencesCount + dueLeadsCount;
    const aiConversations = contactedLeads;
    const bookingsPending = bookingTasks + proposalLeads;
    const humanAttention = humanAttentionTasks;

    // Fetch actual scheduled due contacts, active conversations, bookings, and human attention items
    const [
      dueTasksList,
      dueSequencesList,
      dueLeadsList,
      conversationLeadsList,
      bookingTasksList,
      proposalLeadsList,
      humanTasksList,
    ] = await Promise.all([
      prisma.task.findMany({
        where: {
          status: { in: ['OPEN', 'IN_PROGRESS'] },
          dueAt: { lte: next24h },
        },
        include: { lead: { select: { id: true, name: true, phone: true, email: true, company: true } } },
        orderBy: { dueAt: 'asc' },
        take: 25,
      }),
      prisma.followUpSequence.findMany({
        where: {
          status: 'SCHEDULED',
          scheduledFor: { lte: next24h },
        },
        include: { lead: { select: { id: true, name: true, phone: true, email: true, company: true } } },
        orderBy: { scheduledFor: 'asc' },
        take: 25,
      }),
      prisma.lead.findMany({
        where: {
          status: { in: ['NEW', 'CONTACTED', 'QUALIFIED', 'PROPOSAL'] },
          nextFollowUp: { lte: now },
        },
        select: { id: true, name: true, phone: true, email: true, company: true, serviceInterest: true, nextFollowUp: true },
        orderBy: { nextFollowUp: 'asc' },
        take: 25,
      }),
      prisma.lead.findMany({
        where: { status: { in: ['CONTACTED', 'QUALIFIED'] } },
        select: { id: true, name: true, phone: true, email: true, company: true, status: true, serviceInterest: true, updatedAt: true },
        orderBy: { updatedAt: 'desc' },
        take: 30,
      }),
      prisma.task.findMany({
        where: {
          type: { in: ['DEMO', 'MEETING', 'SITE_VISIT'] },
          status: 'OPEN',
        },
        include: { lead: { select: { id: true, name: true, phone: true, email: true, company: true } } },
        orderBy: { dueAt: 'asc' },
        take: 25,
      }),
      prisma.lead.findMany({
        where: { status: 'PROPOSAL' },
        select: { id: true, name: true, phone: true, email: true, company: true, serviceInterest: true, estimatedValue: true, updatedAt: true },
        orderBy: { updatedAt: 'desc' },
        take: 25,
      }),
      prisma.task.findMany({
        where: {
          status: 'OPEN',
          OR: [
            { description: { contains: 'escalat', mode: 'insensitive' } },
            { title: { contains: 'HUMAN ESCALATION', mode: 'insensitive' } },
            { title: { contains: 'WhatsApp Reply', mode: 'insensitive' } },
          ],
        },
        include: { lead: { select: { id: true, name: true, phone: true, email: true, company: true } } },
        orderBy: { dueAt: 'asc' },
        take: 25,
      }),
    ]);

    const dueContacts = [
      ...dueTasksList.map((t) => ({
        id: `task-${t.id}`,
        kind: 'TASK',
        title: t.title,
        channel: t.type,
        leadName: t.lead?.name || 'General Task',
        company: t.lead?.company || '',
        phone: t.lead?.phone || '',
        email: t.lead?.email || '',
        dueAt: t.dueAt.toISOString(),
      })),
      ...dueSequencesList.map((s) => ({
        id: `seq-${s.id}`,
        kind: `DAY_${s.dayNumber}`,
        title: `Day ${s.dayNumber} Auto Follow-up`,
        channel: s.channel,
        leadName: s.lead?.name || 'Lead',
        company: s.lead?.company || '',
        phone: s.lead?.phone || '',
        email: s.lead?.email || '',
        dueAt: s.scheduledFor.toISOString(),
      })),
      ...dueLeadsList.map((l) => ({
        id: `lead-${l.id}`,
        kind: 'LEAD_FOLLOWUP',
        title: l.serviceInterest || 'Lead Follow-up Due',
        channel: l.phone ? 'WHATSAPP' : 'GMAIL',
        leadName: l.name,
        company: l.company || '',
        phone: l.phone || '',
        email: l.email || '',
        dueAt: (l.nextFollowUp || now).toISOString(),
      })),
    ];

    const conversationThreads = conversationLeadsList.map((l) => ({
      id: `conv-${l.id}`,
      kind: l.status,
      title: l.serviceInterest || 'Bilingual Tamil & English Thread',
      channel: l.phone ? 'WHATSAPP / VOICE' : 'GMAIL',
      leadName: l.name,
      company: l.company || '',
      phone: l.phone || '',
      email: l.email || '',
      dueAt: l.updatedAt.toISOString(),
    }));

    const pendingBookings = [
      ...bookingTasksList.map((t) => ({
        id: `book-task-${t.id}`,
        kind: t.type,
        title: t.title,
        channel: t.type,
        leadName: t.lead?.name || 'Booking',
        company: t.lead?.company || '',
        phone: t.lead?.phone || '',
        email: t.lead?.email || '',
        dueAt: t.dueAt.toISOString(),
      })),
      ...proposalLeadsList.map((l) => ({
        id: `prop-${l.id}`,
        kind: 'PROPOSAL',
        title: `${l.serviceInterest || 'Quotation Review'}${l.estimatedValue ? ` (₹${Number(l.estimatedValue).toLocaleString('en-IN')})` : ''}`,
        channel: 'QUOTATION',
        leadName: l.name,
        company: l.company || '',
        phone: l.phone || '',
        email: l.email || '',
        dueAt: l.updatedAt.toISOString(),
      })),
    ];

    const humanAttentionList = humanTasksList.map((t) => ({
      id: `hum-${t.id}`,
      kind: 'ESCALATED',
      title: t.title,
      channel: t.type,
      leadName: t.lead?.name || 'Lead',
      company: t.lead?.company || '',
      phone: t.lead?.phone || '',
      email: t.lead?.email || '',
      dueAt: t.dueAt.toISOString(),
    }));

    return res.json({
      metrics: {
        dueFollowups,
        aiConversations,
        bookingsPending,
        humanAttention,
      },
      dueContacts,
      conversationThreads,
      pendingBookings,
      humanAttentionList,
      controls: automationControls,
      recentLogs: activityLogs.slice(0, 10),
      timestamp: new Date().toISOString(),
    });
  } catch (err: any) {
    console.error('[Automation] Overview failed:', err);
    return res.status(500).json({ error: 'Failed to fetch automation overview' });
  }
});

// -------------------------------------------------------------
// 2. POST /api/v1/automation/toggle
// Toggle automation engine controls
// -------------------------------------------------------------
router.post('/toggle', (req: Request, res: Response) => {
  const { key, value } = req.body;
  if (key in automationControls) {
    (automationControls as any)[key] = Boolean(value);
    logActivity({
      action: `Automation Control ${key} set to ${value}`,
      channel: 'SYSTEM',
      status: 'SUCCESS',
      details: `User toggled automation switch ${key}`,
    });
    return res.json({ success: true, controls: automationControls });
  }
  return res.status(400).json({ error: 'Invalid control key' });
});

// -------------------------------------------------------------
// 3. POST /api/v1/automation/run
// Executes the 8-Step NEXUS AI Follow-up Engine across leads
// -------------------------------------------------------------
router.post('/run', async (req: Request, res: Response) => {
  try {
    const candidateLeads = await prisma.lead.findMany({
      where: {
        status: { in: ['NEW', 'CONTACTED', 'QUALIFIED', 'PROPOSAL'] },
      },
      take: 20,
      orderBy: { updatedAt: 'asc' },
    });

    let processedCount = 0;
    let scheduledTasks = 0;
    let escalatedCount = 0;

    for (const lead of candidateLeads) {
      const notes = (lead.notes || '').toLowerCase();

      // Safeguard 1: Opt-Out Check
      if (/stop|unsubscribe|opt out|don't call|do not call|வேண்டாம்/i.test(notes)) {
        await prisma.lead.update({
          where: { id: lead.id },
          data: { status: 'LOST', notes: `${lead.notes || ''}\n[Safeguard] Customer opted out of automated messages.` },
        });
        logActivity({
          leadId: lead.id,
          leadName: lead.name,
          action: 'Opt-out Safeguard Enforced',
          channel: 'SYSTEM',
          status: 'SKIPPED',
          details: 'Sequence stopped per customer opt-out request',
        });
        continue;
      }

      // Safeguard 2: Escalate Complaints & Complex Negotiations
      if (/complaint|angry|lawyer|escalat|custom erp|complex|discount 50%/i.test(notes)) {
        await prisma.task.create({
          data: {
            title: `[HUMAN ESCALATION] Review lead: ${lead.name}`,
            description: `Automated engine flagged lead for human sales owner intervention. Notes: ${lead.notes}`,
            type: 'CALL',
            status: 'OPEN',
            dueAt: new Date(),
            leadId: lead.id,
            assigneeId: req.user?.id,
          },
        });
        escalatedCount++;
        logActivity({
          leadId: lead.id,
          leadName: lead.name,
          action: 'Escalated to Human Owner',
          channel: 'ESCALATION',
          status: 'ESCALATED',
          details: 'Objection / complaint requires human sales negotiation',
        });
        continue;
      }

      // Step 2 & 4 & 5: Auto-schedule next follow-up if none exists
      const existingTask = await prisma.task.findFirst({
        where: {
          leadId: lead.id,
          status: 'OPEN',
        },
      });

      if (!existingTask) {
        // Schedule next contact in 2 days
        const nextDue = new Date(Date.now() + 48 * 60 * 60 * 1000);
        await prisma.task.create({
          data: {
            title: `AI Automated Follow-up: ${lead.serviceInterest || 'General Inquiry'}`,
            description: `Automated multi-channel follow-up step. Language: Tamil & English. Follow up on requirement details and quotation readiness.`,
            type: lead.phone ? 'WHATSAPP' : 'EMAIL',
            status: 'OPEN',
            dueAt: nextDue,
            leadId: lead.id,
            assigneeId: req.user?.id,
          },
        });

        await prisma.lead.update({
          where: { id: lead.id },
          data: {
            status: lead.status === 'NEW' ? 'CONTACTED' : lead.status,
            nextFollowUp: nextDue,
          },
        });

        scheduledTasks++;
        logActivity({
          leadId: lead.id,
          leadName: lead.name,
          action: 'Auto Follow-up Scheduled',
          channel: 'WHATSAPP',
          status: 'SCHEDULED',
          details: `Next contact timed for ${nextDue.toLocaleDateString('en-IN')}`,
        });
      }

      processedCount++;
    }

    return res.json({
      success: true,
      message: `NEXUS Follow-up Engine processed ${processedCount} leads. Scheduled ${scheduledTasks} new follow-up tasks, escalated ${escalatedCount} to human owners.`,
      processedCount,
      scheduledTasks,
      escalatedCount,
      recentLogs: activityLogs.slice(0, 10),
    });
  } catch (err: any) {
    console.error('[Automation] Engine execution failed:', err);
    return res.status(500).json({ error: 'Engine execution failed', details: err?.message });
  }
});

// -------------------------------------------------------------
// 4. GET /api/v1/automation/daily-report
// Generates an automated daily sales & follow-up executive summary
// -------------------------------------------------------------
router.get('/daily-report', async (_req: Request, res: Response) => {
  try {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const [
      totalLeads,
      totalActive,
      wonCount,
      newToday,
      sentSequences,
      completedTasks,
      proposalCount,
      humanAttentionPending,
      pipelineAggregate,
      serviceGroups,
      optOutsHandled,
      cancelledSequences,
    ] = await Promise.all([
      prisma.lead.count(),
      prisma.lead.count({ where: { status: { in: ['NEW', 'CONTACTED', 'QUALIFIED', 'PROPOSAL'] } } }),
      prisma.lead.count({ where: { status: 'WON' } }),
      prisma.lead.count({ where: { createdAt: { gte: today } } }),
      prisma.followUpSequence.count({ where: { status: 'SENT' } }),
      prisma.task.count({ where: { status: 'COMPLETED' } }),
      prisma.lead.count({ where: { status: 'PROPOSAL' } }),
      prisma.task.count({
        where: {
          status: 'OPEN',
          OR: [
            { description: { contains: 'escalat', mode: 'insensitive' } },
            { title: { contains: 'HUMAN ESCALATION', mode: 'insensitive' } },
            { title: { contains: 'WhatsApp Reply', mode: 'insensitive' } },
          ],
        },
      }),
      prisma.lead.aggregate({
        where: { status: { in: ['NEW', 'CONTACTED', 'QUALIFIED', 'PROPOSAL'] } },
        _sum: { estimatedValue: true },
      }),
      prisma.lead.groupBy({
        by: ['serviceCategory'],
        _count: { id: true },
        orderBy: { _count: { id: 'desc' } },
        take: 4,
      }),
      prisma.lead.count({ where: { doNotContact: true } }),
      prisma.followUpSequence.count({ where: { status: 'CANCELLED' } }),
    ]);

    const aiFollowupsCompleted = sentSequences + completedTasks;
    const conversionRateNum = totalLeads > 0 ? ((wonCount / totalLeads) * 100).toFixed(1) : '0.0';
    const projectedRevenueNum = Number(pipelineAggregate._sum.estimatedValue || 0);

    const topServicesInDemand = serviceGroups.map((g) => ({
      service: (g.serviceCategory || 'CUSTOM_SOFTWARE_WEB').replace(/_/g, ' '),
      share: totalLeads > 0 ? `${Math.round((g._count.id / totalLeads) * 100)}%` : '0%',
    }));

    const report = {
      date: new Date().toLocaleDateString('en-IN', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }),
      executiveSummary: {
        totalPipelineActive: totalActive,
        newLeadsCapturedToday: newToday,
        dealsWonThisMonth: wonCount,
        aiFollowupsCompleted,
        quotationsGenerated: proposalCount,
        humanAttentionPending,
        conversionRate: `${conversionRateNum}%`,
        projectedRevenue: `₹${projectedRevenueNum.toLocaleString('en-IN')}`,
      },
      bilingualHighlights: {
        tamil: `மொத்தம் ${totalActive} செயலில் உள்ள லீட்கள், ${aiFollowupsCompleted} பின்தொடர்தல்கள் நிறைவடைந்துள்ளன, ${proposalCount} கோட்டேஷன் நிலை மற்றும் ${humanAttentionPending} மனித கவனத்திற்கு உள்ளன.`,
        english: `${totalActive} active pipeline leads, ${aiFollowupsCompleted} follow-ups completed, ${proposalCount} in proposal/quotation stage, and ${humanAttentionPending} awaiting human attention.`,
      },
      topServicesInDemand,
      safeguardMetrics: {
        optOutsHandled,
        cancelledSequences,
        humanEscalationsOpen: humanAttentionPending,
      },
    };

    return res.json({ success: true, report });
  } catch (err: any) {
    console.error('[Automation] Daily report generation failed:', err);
    return res.status(500).json({ error: 'Failed to generate daily report' });
  }
});

// -------------------------------------------------------------
// 5. GET /api/v1/automation/logs
// Returns the audit log of all automated actions
// -------------------------------------------------------------
router.get('/logs', (_req: Request, res: Response) => {
  return res.json({ logs: activityLogs });
});

// -------------------------------------------------------------
// 6. GET /api/v1/automation/sequences
// Lists Day 1, Day 3, and Day 5 follow-up sequences
// -------------------------------------------------------------
router.get('/sequences', async (_req: Request, res: Response) => {
  try {
    const sequences = await prisma.followUpSequence.findMany({
      include: {
        lead: {
          select: {
            id: true,
            name: true,
            phone: true,
            email: true,
            status: true,
            whatsappOptIn: true,
            emailOptIn: true,
            doNotContact: true,
          },
        },
      },
      orderBy: [{ scheduledFor: 'asc' }],
      take: 100,
    });
    return res.json({ sequences });
  } catch (err: any) {
    console.error('[Automation] Failed to load sequences:', err);
    return res.status(500).json({ error: 'Failed to load Day 1/3/5 sequences' });
  }
});

// -------------------------------------------------------------
// 7. POST /api/v1/automation/schedule/:leadId
// Manually schedule Day 1, Day 3, Day 5 follow-ups for a lead
// -------------------------------------------------------------
router.post('/schedule/:leadId', async (req: Request, res: Response) => {
  try {
    const leadId = String(req.params.leadId);
    const result = await scheduleDay135FollowUps(leadId);
    return res.json({ success: true, ...result });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to schedule follow-ups' });
  }
});

// -------------------------------------------------------------
// 8. POST /api/v1/automation/cancel/:leadId
// Manually cancel pending follow-ups for a lead
// -------------------------------------------------------------
router.post('/cancel/:leadId', async (req: Request, res: Response) => {
  try {
    const leadId = String(req.params.leadId);
    const count = await cancelFollowUpsForLead(leadId, 'Cancelled manually from Automation dashboard');
    return res.json({ success: true, cancelledCount: count });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to cancel follow-ups' });
  }
});

// -------------------------------------------------------------
// 9. POST /api/v1/automation/process-due
// Runs the Day 1/3/5 due follow-up dispatcher immediately
// -------------------------------------------------------------
router.post('/process-due', async (_req: Request, res: Response) => {
  try {
    const summary = await processDueFollowUps();
    return res.json({ success: true, ...summary });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to process due follow-ups' });
  }
});

// -------------------------------------------------------------
// 10. GET /api/v1/automation/communications
// Returns persisted CommunicationLog history and error logs
// -------------------------------------------------------------
router.get('/communications', async (req: Request, res: Response) => {
  try {
    const channel = typeof req.query.channel === 'string' ? req.query.channel : undefined;
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;

    const logs = await prisma.communicationLog.findMany({
      where: {
        ...(channel ? { channel: channel as any } : {}),
        ...(status ? { status } : {}),
      },
      include: {
        lead: { select: { id: true, name: true, phone: true, email: true, status: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return res.json({ communications: logs });
  } catch (err: any) {
    console.error('[Automation] Failed to load communication logs:', err);
    return res.status(500).json({ error: 'Failed to load communication logs' });
  }
});

export default router;
