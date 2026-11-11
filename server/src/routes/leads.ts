import { Router } from 'express';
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

// GET all leads with pagination & search
router.get('/', async (req, res) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(1000, Math.max(1, Number(req.query.limit) || 50));
  const q = String(req.query.q || '').trim();
  const status = String(req.query.status || '');

  const where: any = {
    ...(status ? { status } : {}),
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
      include: { assignedTo: { select: { id: true, name: true } } },
    }),
    prisma.lead.count({ where }),
  ]);

  res.json({ items, total, page, limit, totalPages: Math.ceil(total / limit) });
});

// POST Bulk upload leads from Excel / CSV
router.post('/bulk', async (req, res) => {
  const { leads } = req.body;
  if (!Array.isArray(leads) || leads.length === 0) {
    return res.status(400).json({ error: 'Payload must include a non-empty "leads" array.' });
  }

  const userId = req.user!.id;
  const validData: any[] = [];
  const errors: any[] = [];

  for (let i = 0; i < leads.length; i++) {
    const raw = leads[i];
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
      inserted: result.count,
      totalProcessed: leads.length,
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
});

// POST Create single lead
router.post('/', async (req, res) => {
  const p = schema.safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: p.error.flatten() });
  const d: any = { ...p.data, createdById: req.user!.id };
  if (d.email === '') delete d.email;
  const lead = await prisma.lead.create({ data: d });
  res.status(201).json(lead);
});

// GET single lead
router.get('/:id', async (req, res) => {
  const lead = await prisma.lead.findUnique({
    where: { id: req.params.id },
    include: { tasks: true, customer: true },
  });
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  res.json(lead);
});

// PATCH update lead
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

// DELETE lead
router.delete('/:id', async (req, res) => {
  try {
    await prisma.lead.delete({ where: { id: req.params.id } });
    res.status(204).send();
  } catch {
    return res.status(404).json({ error: 'Lead not found' });
  }
});

export default router;
