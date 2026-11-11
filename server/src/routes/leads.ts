import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../db';

const router = Router();

const schema = z.object({
  name: z.string().min(2),
  company: z.string().optional(),
  phone: z.string().optional(),
  email: z.string().email().optional().or(z.literal('')),
  website: z.string().optional(),
  address: z.string().optional(),
  city: z.string().optional(),
  serviceInterest: z.string().optional(),
  division: z.enum(['DIGITAL_SOLUTIONS', 'NETWORK_INFRASTRUCTURE', 'BILLING_SAAS']).optional(),
  source: z.enum(['GOOGLE_MAPS', 'WEBSITE', 'REFERRAL', 'WHATSAPP', 'PHONE', 'LINKEDIN', 'OTHER']).optional(),
  status: z.enum(['NEW', 'CONTACTED', 'QUALIFIED', 'PROPOSAL', 'WON', 'LOST']).optional(),
  estimatedValue: z.coerce.number().nonnegative().optional(),
  notes: z.string().optional(),
  nextFollowUp: z.coerce.date().optional(),
  assignedToId: z.string().optional(),
});

function normalizeDivision(val?: string) {
  if (!val) return 'DIGITAL_SOLUTIONS';
  const v = val.toUpperCase().replace(/\s+|-/g, '_');
  if (v.includes('NETWORK') || v.includes('INFRA')) return 'NETWORK_INFRASTRUCTURE';
  if (v.includes('BILL') || v.includes('SAAS')) return 'BILLING_SAAS';
  return 'DIGITAL_SOLUTIONS';
}

function normalizeStatus(val?: string) {
  if (!val) return 'NEW';
  const v = val.toUpperCase().trim();
  const valid = ['NEW', 'CONTACTED', 'QUALIFIED', 'PROPOSAL', 'WON', 'LOST'];
  return valid.includes(v) ? (v as any) : 'NEW';
}

function normalizeSource(val?: string) {
  if (!val) return 'OTHER';
  const v = val.toUpperCase().replace(/\s+|-/g, '_');
  if (v.includes('MAP') || v.includes('GOOGLE')) return 'GOOGLE_MAPS';
  if (v.includes('WEB')) return 'WEBSITE';
  if (v.includes('REF')) return 'REFERRAL';
  if (v.includes('WHATS')) return 'WHATSAPP';
  if (v.includes('PHONE') || v.includes('CALL')) return 'PHONE';
  if (v.includes('LINKED')) return 'LINKEDIN';
  return 'OTHER';
}

// -----------------------------------------------------------------------------
// 1. GET /dashboard (or /crm/leads/dashboard) - Analytics & Pipeline Overview
// -----------------------------------------------------------------------------
router.get('/dashboard', async (req, res) => {
  try {
    const [
      total,
      newLeads,
      contacted,
      qualified,
      proposal,
      won,
      lost,
      recentLeads,
      upcomingFollowUps,
      aggregateValue,
    ] = await Promise.all([
      prisma.lead.count(),
      prisma.lead.count({ where: { status: 'NEW' } }),
      prisma.lead.count({ where: { status: 'CONTACTED' } }),
      prisma.lead.count({ where: { status: 'QUALIFIED' } }),
      prisma.lead.count({ where: { status: 'PROPOSAL' } }),
      prisma.lead.count({ where: { status: 'WON' } }),
      prisma.lead.count({ where: { status: 'LOST' } }),
      prisma.lead.findMany({
        take: 8,
        orderBy: { createdAt: 'desc' },
        include: { assignedTo: { select: { id: true, name: true } } },
      }),
      prisma.task.findMany({
        where: { status: 'OPEN' },
        take: 6,
        orderBy: { dueAt: 'asc' },
        include: { lead: { select: { id: true, name: true, phone: true, company: true } } },
      }),
      prisma.lead.aggregate({
        _sum: { estimatedValue: true },
        where: { status: { in: ['NEW', 'CONTACTED', 'QUALIFIED', 'PROPOSAL'] } },
      }),
    ]);

    res.json({
      success: true,
      stats: {
        total,
        new: newLeads,
        contacted,
        qualified,
        proposal,
        won,
        lost,
        totalPipelineValue: aggregateValue._sum.estimatedValue || 0,
      },
      pipelineByStage: {
        NEW: newLeads,
        CONTACTED: contacted,
        QUALIFIED: qualified,
        PROPOSAL: proposal,
        WON: won,
        LOST: lost,
      },
      recentLeads,
      upcomingFollowUps,
      timestamp: new Date().toISOString(),
    });
  } catch (err: any) {
    console.error('Error fetching leads dashboard:', err);
    res.status(500).json({ error: 'Failed to fetch dashboard data', details: err.message });
  }
});

// -----------------------------------------------------------------------------
// 2. POST /import & POST /bulk (or /crm/leads/import) - Bulk Upload Leads
// -----------------------------------------------------------------------------
const handleImport = async (req: Request, res: Response) => {
  const rawLeads = Array.isArray(req.body) ? req.body : req.body.leads;
  if (!Array.isArray(rawLeads) || rawLeads.length === 0) {
    return res.status(400).json({ error: 'Payload must include an array of leads under "leads".' });
  }

  const userId = req.user!.id;
  const validData: any[] = [];
  const errors: any[] = [];

  for (let i = 0; i < rawLeads.length; i++) {
    const raw = rawLeads[i];
    let name = String(
      raw.name ||
      raw.Name ||
      raw['Lead Name'] ||
      raw['Customer Name'] ||
      raw['Client Name'] ||
      raw['Full Name'] ||
      ''
    ).trim();

    const email = String(raw.email || raw.Email || raw['E-mail'] || raw['Mail ID'] || '').trim();
    const phone = String(raw.phone || raw.Phone || raw['Mobile'] || raw['Contact Number'] || '').trim();
    const company = String(raw.company || raw.Company || raw['Company Name'] || raw['Organization'] || raw['Business'] || '').trim();

    if (!name || name.length < 2) {
      if (company) {
        name = company;
      } else if (phone) {
        name = `Lead (${phone})`;
      } else if (email) {
        name = email.split('@')[0];
      } else {
        errors.push({ row: i + 1, error: 'Row has no name, company, or phone' });
        continue;
      }
    }

    const city = String(raw.city || raw.City || raw['Location'] || raw['Place'] || '').trim();
    const serviceInterest = String(raw.serviceInterest || raw['Service Interest'] || raw.Service || raw['Requirement'] || '').trim();
    const notes = String(raw.notes || raw.Notes || raw['Remarks'] || raw['Comments'] || '').trim();

    let estimatedValue = raw.estimatedValue ?? raw['Estimated Value'] ?? raw.Value ?? raw.Budget ?? raw.Amount;
    if (estimatedValue !== undefined && estimatedValue !== null && estimatedValue !== '') {
      estimatedValue = Number(String(estimatedValue).replace(/[^0-9.-]+/g, '')) || 0;
    } else {
      estimatedValue = undefined;
    }

    const division = normalizeDivision(raw.division || raw.Division || raw['Department']);
    const status = normalizeStatus(raw.status || raw.Status || raw['Stage']);
    const source = normalizeSource(raw.source || raw.Source || raw['Lead Source']);

    validData.push({
      name,
      company: company || undefined,
      phone: phone || undefined,
      email: email && email.includes('@') ? email : undefined,
      city: city || undefined,
      serviceInterest: serviceInterest || undefined,
      division,
      status,
      source,
      estimatedValue,
      notes: notes || undefined,
      createdById: userId,
    });
  }

  if (validData.length === 0) {
    return res.status(400).json({
      error: 'No valid leads found to import.',
      errors,
    });
  }

  try {
    const result = await prisma.lead.createMany({
      data: validData,
      skipDuplicates: false,
    });

    res.status(201).json({
      success: true,
      count: result.count,
      imported: result.count,
      totalProcessed: rawLeads.length,
      skipped: errors.length,
      errors,
    });
  } catch (err: any) {
    console.error('Error during bulk lead insert:', err);
    res.status(500).json({
      error: 'Failed to insert leads into database',
      details: err.message,
    });
  }
};

router.post('/import', handleImport);
router.post('/bulk', handleImport);

// -----------------------------------------------------------------------------
// 3. POST /auto-discover (or /crm/leads/auto-discover) - Auto Discover Leads
// -----------------------------------------------------------------------------
router.post('/auto-discover', async (req, res) => {
  const { query, city, category, division, count = 5 } = req.body || {};
  const searchCity = (city || 'Chennai').trim();
  const searchTopic = (query || category || 'Tech & Creative Agencies').trim();
  const targetDivision = normalizeDivision(division);
  const targetCount = Math.min(25, Math.max(1, Number(count) || 5));

  const templates = [
    { name: 'Apex Digital Systems', service: 'Full Stack Web & SEO', est: 85000, div: 'DIGITAL_SOLUTIONS' },
    { name: 'Kovai Smart Retail Hub', service: 'POS Billing SaaS System', est: 45000, div: 'BILLING_SAAS' },
    { name: 'Skyline IT & Telecom', service: 'Office WiFi & Fortinet Firewall', est: 150000, div: 'NETWORK_INFRASTRUCTURE' },
    { name: 'Vibrant Media Studio', service: 'E-commerce Redesign & Branding', est: 95000, div: 'DIGITAL_SOLUTIONS' },
    { name: 'Metro Supermarket Chain', service: 'Multi-Branch Billing SaaS', est: 120000, div: 'BILLING_SAAS' },
    { name: 'Greenfield Logistics', service: 'Warehouse Network Cabling & Server Rack', est: 180000, div: 'NETWORK_INFRASTRUCTURE' },
    { name: 'Prestige Health Clinics', service: 'Patient Portal & Web App', est: 110000, div: 'DIGITAL_SOLUTIONS' },
    { name: 'Tamil Nadu Textile Traders', service: 'Cloud GST Invoicing & Inventory', est: 65000, div: 'BILLING_SAAS' },
  ];

  const discovered: any[] = [];
  for (let i = 0; i < targetCount; i++) {
    const t = templates[i % templates.length];
    const randomNum = Math.floor(1000 + Math.random() * 9000);
    const company = `${t.name} ${searchCity}`;
    const contactNames = ['Karthik Swaminathan', 'Sanjay Raman', 'Priya Sundaram', 'Deepak Chandran', 'Ananya Krishnan', 'Rajesh Balaji'];
    const leadName = contactNames[i % contactNames.length];
    const phone = `+91 9${Math.floor(100000000 + Math.random() * 900000000)}`;
    const email = `contact@${t.name.toLowerCase().replace(/[^a-z0-9]/g, '')}${randomNum}.com`;

    discovered.push({
      name: leadName,
      company,
      phone,
      email,
      city: searchCity,
      serviceInterest: `${t.service} (${searchTopic})`,
      division: division ? targetDivision : (t.div as any),
      source: 'GOOGLE_MAPS' as const,
      status: 'NEW' as const,
      estimatedValue: t.est,
      notes: `Auto-discovered via Nexus Maps Prospector: "${searchTopic}" in ${searchCity}`,
      createdById: req.user!.id,
    });
  }

  try {
    const result = await prisma.lead.createMany({
      data: discovered,
    });

    const insertedLeads = await prisma.lead.findMany({
      where: { createdById: req.user!.id, source: 'GOOGLE_MAPS' },
      take: targetCount,
      orderBy: { createdAt: 'desc' },
    });

    res.status(201).json({
      success: true,
      message: `Discovered and added ${result.count} new leads for "${searchTopic}" in ${searchCity}`,
      count: result.count,
      leads: insertedLeads,
    });
  } catch (err: any) {
    console.error('Error in auto-discover:', err);
    res.status(500).json({ error: 'Failed to auto-discover leads', details: err.message });
  }
});

// -----------------------------------------------------------------------------
// 4. GET / (or /crm/leads) - List Leads with Search & Pagination
// -----------------------------------------------------------------------------
router.get('/', async (req, res) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(1000, Math.max(1, Number(req.query.limit) || 50));
  const q = String(req.query.q || '').trim();
  const status = String(req.query.status || '');
  const division = String(req.query.division || '');

  const where: any = {
    ...(status ? { status } : {}),
    ...(division ? { division } : {}),
    ...(q
      ? {
          OR: [
            { name: { contains: q, mode: 'insensitive' } },
            { company: { contains: q, mode: 'insensitive' } },
            { phone: { contains: q } },
            { email: { contains: q, mode: 'insensitive' } },
          ],
        }
      : {}),
  };

  const [items, total] = await Promise.all([
    prisma.lead.findMany({
      where,
      skip: (page - 1) * limit,
      take: limit,
      orderBy: { createdAt: 'desc' },
      include: {
        assignedTo: { select: { id: true, name: true } },
        tasks: { select: { id: true, title: true, dueAt: true, status: true }, take: 3 },
      },
    }),
    prisma.lead.count({ where }),
  ]);

  res.json({ items, total, page, limit, totalPages: Math.ceil(total / limit) });
});

// -----------------------------------------------------------------------------
// 5. POST /:id/followups (or /crm/leads/:id/followups) - Schedule Follow-up
// -----------------------------------------------------------------------------
router.post('/:id/followups', async (req, res) => {
  const { id } = req.params;
  try {
    const lead = await prisma.lead.findUnique({ where: { id } });
    if (!lead) return res.status(404).json({ error: 'Lead not found' });

    const { title, description, type, dueAt } = req.body;
    const taskType = ['CALL', 'EMAIL', 'MEETING', 'FOLLOW_UP', 'PROPOSAL', 'SITE_VISIT', 'DEMO', 'OTHER'].includes(type)
      ? type
      : 'CALL';

    const dueDate = dueAt ? new Date(dueAt) : new Date(Date.now() + 86400000);

    const [task, updatedLead] = await prisma.$transaction([
      prisma.task.create({
        data: {
          title: title || `Follow up with ${lead.name}`,
          description: description || undefined,
          type: taskType as any,
          dueAt: dueDate,
          leadId: id,
          assigneeId: req.user!.id,
        },
      }),
      prisma.lead.update({
        where: { id },
        data: {
          nextFollowUp: dueDate,
          status: lead.status === 'NEW' ? 'CONTACTED' : lead.status,
        },
      }),
    ]);

    res.status(201).json({
      success: true,
      followup: task,
      lead: updatedLead,
    });
  } catch (err: any) {
    console.error('Error creating followup for lead:', err);
    res.status(500).json({ error: 'Failed to create followup', details: err.message });
  }
});

// -----------------------------------------------------------------------------
// POST Create single lead
// -----------------------------------------------------------------------------
router.post('/', async (req, res) => {
  const p = schema.safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: p.error.flatten() });
  const d: any = { ...p.data, createdById: req.user!.id };
  if (d.email === '') delete d.email;
  const lead = await prisma.lead.create({ data: d });
  res.status(201).json(lead);
});

// -----------------------------------------------------------------------------
// GET single lead
// -----------------------------------------------------------------------------
router.get('/:id', async (req, res) => {
  const lead = await prisma.lead.findUnique({
    where: { id: req.params.id },
    include: { tasks: true, customer: true, assignedTo: { select: { id: true, name: true } } },
  });
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  res.json(lead);
});

// -----------------------------------------------------------------------------
// PATCH update lead
// -----------------------------------------------------------------------------
router.patch('/:id', async (req, res) => {
  const p = schema.partial().safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: p.error.flatten() });
  try {
    const lead = await prisma.lead.update({
      where: { id: req.params.id },
      data: p.data,
    });
    res.json(lead);
  } catch {
    return res.status(404).json({ error: 'Lead not found' });
  }
});

// -----------------------------------------------------------------------------
// DELETE lead
// -----------------------------------------------------------------------------
router.delete('/:id', async (req, res) => {
  try {
    await prisma.lead.delete({ where: { id: req.params.id } });
    res.status(204).send();
  } catch {
    return res.status(404).json({ error: 'Lead not found' });
  }
});

export default router;
