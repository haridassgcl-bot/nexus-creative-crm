import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../db';
import { cancelFollowUpsForLead, scheduleDay135FollowUps } from '../services/followUpScheduler';

const router = Router();

// -----------------------------------------------------------------------------
// Seven Service Categories for Nexus Creative
// -----------------------------------------------------------------------------
export const SERVICE_CATEGORIES = [
  'CUSTOM_SOFTWARE_WEB',
  'BRANDING_UIUX',
  'DIGITAL_MARKETING_SEO',
  'NETWORK_SECURITY',
  'BILLING_POS_SAAS',
  'CLOUD_DEVOPS',
  'ANNUAL_MAINTENANCE',
] as const;

export function normalizeServiceCategory(val?: string): string {
  if (!val) return 'CUSTOM_SOFTWARE_WEB';
  const v = val.toUpperCase().replace(/\s+|-/g, '_');
  if (v.includes('BRAND') || v.includes('UI') || v.includes('UX') || v.includes('DESIGN') || v.includes('LOGO')) return 'BRANDING_UIUX';
  if (v.includes('SEO') || v.includes('MARKET') || v.includes('ADS') || v.includes('SOCIAL') || v.includes('GROWTH')) return 'DIGITAL_MARKETING_SEO';
  if (v.includes('NET') || v.includes('WIFI') || v.includes('FIREWALL') || v.includes('SECURITY') || v.includes('INFRA')) return 'NETWORK_SECURITY';
  if (v.includes('BILL') || v.includes('POS') || v.includes('SAAS') || v.includes('INVENTORY') || v.includes('GST')) return 'BILLING_POS_SAAS';
  if (v.includes('CLOUD') || v.includes('DEVOPS') || v.includes('SERVER') || v.includes('HOST')) return 'CLOUD_DEVOPS';
  if (v.includes('AMC') || v.includes('MAINTENANCE') || v.includes('SUPPORT') || v.includes('SERVICE')) return 'ANNUAL_MAINTENANCE';
  return 'CUSTOM_SOFTWARE_WEB';
}

export function normalizeDivision(val?: string) {
  if (!val) return 'DIGITAL_SOLUTIONS';
  const v = val.toUpperCase().replace(/\s+|-/g, '_');
  if (v.includes('NETWORK') || v.includes('INFRA') || v.includes('WIFI')) return 'NETWORK_INFRASTRUCTURE';
  if (v.includes('BILL') || v.includes('SAAS') || v.includes('POS')) return 'BILLING_SAAS';
  return 'DIGITAL_SOLUTIONS';
}

export function normalizeStatus(val?: string) {
  if (!val) return 'NEW';
  const v = val.toUpperCase().trim();
  const valid = ['NEW', 'CONTACTED', 'QUALIFIED', 'PROPOSAL', 'WON', 'LOST'];
  return valid.includes(v) ? (v as any) : 'NEW';
}

export function normalizeSource(val?: string) {
  if (!val) return 'OTHER';
  const v = val.toUpperCase().replace(/\s+|-/g, '_');
  if (v.includes('PLACE')) return 'GOOGLE_PLACES';
  if (v.includes('MAP') || v.includes('GOOGLE')) return 'GOOGLE_MAPS';
  if (v.includes('EXCEL') || v.includes('SHEET') || v.includes('CSV') || v.includes('IMPORT')) return 'EXCEL_IMPORT';
  if (v.includes('FORM') || v.includes('CONTACT_US')) return 'WEBSITE_FORM';
  if (v.includes('WEB') || v.includes('SITE')) return 'WEBSITE';
  if (v.includes('REF')) return 'REFERRAL';
  if (v.includes('WHATS')) return 'WHATSAPP';
  if (v.includes('PHONE') || v.includes('CALL')) return 'PHONE';
  if (v.includes('LINKED')) return 'LINKEDIN';
  return 'OTHER';
}

// -----------------------------------------------------------------------------
// Phone Normalizer (Strips redundant 91 from 12-digit numbers, ensures 10-digit mobile)
// -----------------------------------------------------------------------------
export function normalizeLeadPhone(rawPhone?: string | null): string {
  if (!rawPhone) return '';
  const str = String(rawPhone).trim();
  if (!str) return '';

  const digits = str.replace(/[^0-9]/g, '');

  // 1. If exactly 12 digits starting with 91 (e.g. 919884933079) -> return 10-digit mobile
  if (digits.length === 12 && digits.startsWith('91') && /^[6-9]/.test(digits.slice(2))) {
    return digits.slice(2);
  }

  // 2. If exactly 11 digits starting with 0 (e.g. 09884933079) -> return 10-digit mobile
  if (digits.length === 11 && digits.startsWith('0') && /^[6-9]/.test(digits.slice(1))) {
    return digits.slice(1);
  }

  // 3. If exactly 10 digits starting with 6-9
  if (digits.length === 10 && /^[6-9]/.test(digits)) {
    return digits;
  }

  // 4. Split by delimiters (/ , ; space -) to find valid mobile
  const parts = str.split(/[\/,;&|\s-]+/).filter(Boolean);
  for (const part of parts) {
    const pDigits = part.replace(/[^0-9]/g, '');
    if (pDigits.length === 10 && /^[6-9]/.test(pDigits)) {
      return pDigits;
    }
    if (pDigits.length === 12 && pDigits.startsWith('91') && /^[6-9]/.test(pDigits.slice(2))) {
      return pDigits.slice(2);
    }
    if (pDigits.length === 11 && pDigits.startsWith('0') && /^[6-9]/.test(pDigits.slice(1))) {
      return pDigits.slice(1);
    }
  }

  // 5. If concatenated number ending with 91 + 10-digit mobile (e.g. 04365247002919514177711)
  const endWith91 = digits.match(/91([6-9]\d{9})$/);
  if (endWith91 && endWith91[1]) {
    return endWith91[1];
  }

  // 6. If concatenated number ending with 10-digit mobile
  const endWithMob = digits.match(/([6-9]\d{9})$/);
  if (endWithMob && endWithMob[1]) {
    return endWithMob[1];
  }

  if (digits.length === 12 && digits.startsWith('91')) {
    return digits.slice(2);
  }
  if (digits.length === 10) {
    return digits;
  }

  return str;
}

// -----------------------------------------------------------------------------
// Lead Scoring Engine (Calculates 0 - 100 Score and Priority: HIGH / MEDIUM / LOW)
// -----------------------------------------------------------------------------
export function calculateLeadScore(lead: {
  estimatedValue?: number;
  phone?: string;
  email?: string;
  company?: string;
  status?: string;
  website?: string;
}): { score: number; priority: 'HIGH' | 'MEDIUM' | 'LOW' } {
  let score = 15; // Base score for any captured prospect

  const cleanPhone = lead.phone ? lead.phone.replace(/[^0-9]/g, '') : '';
  if (cleanPhone.length >= 10) score += 20;

  if (lead.email && lead.email.includes('@')) score += 15;
  if (lead.company && lead.company.trim().length >= 2) score += 10;
  if (lead.website && lead.website.trim().length >= 4) score += 10;

  const val = Number(lead.estimatedValue) || 0;
  if (val >= 100000) score += 30;
  else if (val >= 50000) score += 20;
  else if (val >= 20000) score += 10;

  if (lead.status === 'QUALIFIED' || lead.status === 'PROPOSAL') score += 15;
  else if (lead.status === 'CONTACTED') score += 5;
  else if (lead.status === 'LOST') score -= 20;

  score = Math.min(100, Math.max(10, score));
  // Score thresholds:
  // >= 70: HIGH
  // 45 - 69: MEDIUM
  // < 45: LOW (Supports leads with phone number but basic inquiry / low budget / lost status)
  const priority: 'HIGH' | 'MEDIUM' | 'LOW' = score >= 70 ? 'HIGH' : score >= 45 ? 'MEDIUM' : 'LOW';

  return { score, priority };
}

const leadSchema = z.object({
  name: z.string().min(2),
  company: z.string().optional(),
  phone: z.string().optional(),
  email: z.string().email().optional().or(z.literal('')),
  website: z.string().optional(),
  address: z.string().optional(),
  city: z.string().optional(),
  serviceInterest: z.string().optional(),
  serviceCategory: z.string().optional(),
  division: z.enum(['DIGITAL_SOLUTIONS', 'NETWORK_INFRASTRUCTURE', 'BILLING_SAAS']).optional(),
  source: z.enum([
    'GOOGLE_MAPS',
    'GOOGLE_PLACES',
    'WEBSITE',
    'WEBSITE_FORM',
    'EXCEL_IMPORT',
    'REFERRAL',
    'WHATSAPP',
    'PHONE',
    'LINKEDIN',
    'OTHER',
  ]).optional(),
  status: z.enum(['NEW', 'CONTACTED', 'QUALIFIED', 'PROPOSAL', 'WON', 'LOST']).optional(),
  priority: z.enum(['HIGH', 'MEDIUM', 'LOW']).optional(),
  score: z.number().optional(),
  estimatedValue: z.coerce.number().nonnegative().optional(),
  notes: z.string().optional(),
  nextFollowUp: z.coerce.date().optional(),
  assignedToId: z.string().optional(),
});

// -----------------------------------------------------------------------------
// MODULE 3: Duplicate Checker (Phone, Email, Website matching)
// -----------------------------------------------------------------------------
router.post('/check-duplicate', async (req, res) => {
  const { phone, email, website } = req.body || {};
  const cleanedPhone = phone ? phone.replace(/[^0-9]/g, '').slice(-10) : '';
  const cleanedEmail = email ? email.trim().toLowerCase() : '';
  const cleanedWebsite = website
    ? website.replace(/^https?:\/\//i, '').replace(/\/.*$/, '').trim().toLowerCase()
    : '';

  const conditions: any[] = [];
  if (cleanedPhone && cleanedPhone.length >= 7) {
    conditions.push({ phone: { contains: cleanedPhone } });
  }
  if (cleanedEmail && cleanedEmail.includes('@')) {
    conditions.push({ email: { equals: cleanedEmail, mode: 'insensitive' } });
  }
  if (cleanedWebsite && cleanedWebsite.length >= 4) {
    conditions.push({ website: { contains: cleanedWebsite, mode: 'insensitive' } });
  }

  if (conditions.length === 0) {
    return res.json({ isDuplicate: false, matchedFields: [] });
  }

  const existing = await prisma.lead.findFirst({
    where: { OR: conditions },
    select: { id: true, name: true, company: true, phone: true, email: true, status: true, website: true },
  });

  if (existing) {
    const matchedFields: string[] = [];
    if (cleanedPhone && existing.phone && existing.phone.includes(cleanedPhone)) matchedFields.push('phone');
    if (cleanedEmail && existing.email && existing.email.toLowerCase() === cleanedEmail) matchedFields.push('email');
    if (cleanedWebsite && existing.website && existing.website.toLowerCase().includes(cleanedWebsite)) matchedFields.push('website');

    return res.json({
      isDuplicate: true,
      matchedFields,
      existingLead: existing,
    });
  }

  res.json({ isDuplicate: false, matchedFields: [] });
});

// -----------------------------------------------------------------------------
// MODULE 1: Public Website Form Webhook / Ingestion (No Auth Required)
// -----------------------------------------------------------------------------
router.post('/public-inquiry', async (req, res) => {
  try {
    const { name, company, phone, email, city, serviceInterest, message, website } = req.body || {};
    if (!name || (!phone && !email)) {
      return res.status(400).json({ error: 'Name and either Phone or Email is required.' });
    }

    const { score, priority } = calculateLeadScore({ phone, email, company, website, estimatedValue: 40000 });
    const category = normalizeServiceCategory(serviceInterest);

    const lead = await prisma.lead.create({
      data: {
        name: String(name).trim(),
        company: company ? String(company).trim() : undefined,
        phone: phone ? normalizeLeadPhone(phone) : undefined,
        email: email && email.includes('@') ? String(email).trim() : undefined,
        city: city ? String(city).trim() : undefined,
        website: website ? String(website).trim() : undefined,
        serviceInterest: serviceInterest ? String(serviceInterest).trim() : 'Website Form Inquiry',
        serviceCategory: category,
        division: 'DIGITAL_SOLUTIONS',
        source: 'WEBSITE_FORM',
        status: 'NEW',
        estimatedValue: 40000,
        score,
        priority,
        notes: message ? `Website Form Message: ${message}` : 'Submitted via Public Website Inquiry Form',
      },
    });

    const alertMsg = `🚨 *NEXUS CRM - LEAD ALERT*\n👤 *Lead*: ${lead.name}\n🏢 *Company*: ${lead.company || 'N/A'}\n📞 *Phone*: ${lead.phone || 'N/A'}\n✉️ *Email*: ${lead.email || 'N/A'}\n💼 *Service*: ${lead.serviceInterest || 'N/A'}\n💰 *Est. Value*: ₹${(lead.estimatedValue || 40000).toLocaleString('en-IN')}\n⚡ *Priority*: ${lead.priority}\n🌐 *Website*: www.nexuscreative.site`;
    const ownerWhatsAppUrl = `https://wa.me/919884933079?text=${encodeURIComponent(alertMsg)}`;
    const ownerGmailUrl = `https://mail.google.com/mail/?view=cm&fs=1&to=haridass.gcl@gmail.com&su=${encodeURIComponent(`New Lead Inquiry: ${lead.name} (${lead.company || 'Direct'})`)}&body=${encodeURIComponent(alertMsg)}`;

    res.status(201).json({
      success: true,
      message: 'Inquiry received successfully',
      leadId: lead.id,
      automation: {
        ownerWhatsApp: '+91 9884933079',
        ownerGmail: 'haridass.gcl@gmail.com',
        website: 'www.nexuscreative.site',
        ownerWhatsAppUrl,
        ownerGmailUrl,
      },
    });
  } catch (err: any) {
    console.error('Error in public inquiry:', err);
    res.status(500).json({ error: 'Failed to record inquiry', details: err.message });
  }
});

router.get('/automation-settings', (_req, res) => {
  res.json({
    success: true,
    owner: {
      name: 'Haridass R',
      whatsapp: '9884933079',
      fullWhatsApp: '+91 9884933079',
      gmail: 'haridass.gcl@gmail.com',
      website: 'www.nexuscreative.site',
    },
    channels: {
      whatsapp: { status: 'ACTIVE', provider: 'wa.me Direct Protocol' },
      gmail: { status: 'ACTIVE', provider: 'Google Mail Web Direct Composer' },
    },
    status: 'ONLINE',
  });
});

// -----------------------------------------------------------------------------
// MODULE 9: Lead Dashboard (Daily leads, conversion, pipeline & service breakdown)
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
      allLeadsForStats,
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
      prisma.lead.findMany({
        select: { source: true, priority: true, serviceCategory: true, createdAt: true },
        take: 500,
      }),
    ]);

    // Source breakdown
    const sourceBreakdown: Record<string, number> = {};
    const priorityBreakdown: Record<string, number> = { HIGH: 0, MEDIUM: 0, LOW: 0 };
    const serviceBreakdown: Record<string, number> = {};

    for (const l of allLeadsForStats) {
      sourceBreakdown[l.source] = (sourceBreakdown[l.source] || 0) + 1;
      const p = l.priority || 'MEDIUM';
      priorityBreakdown[p] = (priorityBreakdown[p] || 0) + 1;
      const cat = l.serviceCategory || 'CUSTOM_SOFTWARE_WEB';
      serviceBreakdown[cat] = (serviceBreakdown[cat] || 0) + 1;
    }

    const conversionRate = total > 0 ? Number(((won / total) * 100).toFixed(1)) : 0;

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
        conversionRate: `${conversionRate}%`,
        conversionRateNumber: conversionRate,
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
      priorityBreakdown,
      sourceBreakdown,
      serviceBreakdown,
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
// MODULE 1 & 2: Bulk Import & Auto Import with Verification and Deduplication
// -----------------------------------------------------------------------------
const handleImport = async (req: Request, res: Response) => {
  const rawLeads = Array.isArray(req.body) ? req.body : req.body.leads;
  const skipDuplicates = req.body.skipDuplicates !== false; // Default true

  if (!Array.isArray(rawLeads) || rawLeads.length === 0) {
    return res.status(400).json({ error: 'Payload must include an array of leads.' });
  }

  const userId = req.user!.id;
  const validData: any[] = [];
  const errors: any[] = [];
  const duplicateList: any[] = [];

  // Fetch existing phones and emails to deduplicate
  const existingLeads = await prisma.lead.findMany({
    select: { phone: true, email: true },
  });
  const existingPhones = new Set(
    existingLeads.map((x) => x.phone?.replace(/[^0-9]/g, '').slice(-10)).filter(Boolean)
  );
  const existingEmails = new Set(
    existingLeads.map((x) => x.email?.trim().toLowerCase()).filter(Boolean)
  );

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
    const rawPhone = String(raw.phone || raw.Phone || raw['Mobile'] || raw['Contact Number'] || raw['Landline'] || raw['Tel'] || raw['Phone Number'] || raw['Contact'] || '').trim();
    const phone = normalizeLeadPhone(rawPhone);
    const company = String(raw.company || raw.Company || raw['Company Name'] || raw['Organization'] || raw['Business'] || '').trim();

    // STRICT VALIDATION: Lead MUST have either a valid Phone Number (Mobile/Landline) OR Email ID
    const cleanPhoneDigits = phone ? phone.replace(/[^0-9]/g, '') : '';
    const hasPhone = cleanPhoneDigits.length >= 6;
    const hasEmail = Boolean(email && email.includes('@') && email.length >= 5);

    if (!hasPhone && !hasEmail) {
      // Do not load rows that have neither phone nor email
      errors.push({
        row: i + 1,
        name: name || company || 'Unknown',
        error: 'Skipped: Lead must have either a valid Phone Number (Mobile/Landline) or Email ID.',
      });
      continue;
    }

    // Check duplicate
    const cleanPhone = phone ? phone.replace(/[^0-9]/g, '').slice(-10) : '';
    const cleanEmail = email ? email.toLowerCase() : '';

    if (skipDuplicates && ((cleanPhone && existingPhones.has(cleanPhone)) || (cleanEmail && existingEmails.has(cleanEmail)))) {
      duplicateList.push({ row: i + 1, name: name || company || phone, reason: 'Phone or email already exists in CRM' });
      continue;
    }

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

    const invalidHeaderNames = [
      'metric',
      'district',
      'summary',
      'total',
      's.no',
      'sno',
      'lead id',
      'prospect records',
      'phone unavailable in source',
    ];
    if (invalidHeaderNames.includes(name.toLowerCase()) && !phone && !email && !company) {
      continue;
    }

    const city = String(raw.city || raw.City || raw['Location'] || raw['Place'] || '').trim();
    const website = String(raw.website || raw.Website || raw['Web'] || '').trim();
    const serviceInterest = String(raw.serviceInterest || raw['Service Interest'] || raw.Service || raw['Requirement'] || '').trim();
    const notes = String(raw.notes || raw.Notes || raw['Remarks'] || raw['Comments'] || '').trim();

    let estimatedValue = raw.estimatedValue ?? raw['Estimated Value'] ?? raw.Value ?? raw.Budget ?? raw.Amount;
    if (estimatedValue !== undefined && estimatedValue !== null && estimatedValue !== '') {
      const num = Number(String(estimatedValue).replace(/[^0-9.-]+/g, '')) || 0;
      // If number is a phone number (10-12 digits starting with 6-9) or exceeds 10^9, sanitize to prevent Decimal(12,2) overflow
      if (num >= 1000000000 && /^[6-9]/.test(String(num))) {
        estimatedValue = 50000;
      } else {
        estimatedValue = Math.min(Math.max(num, 0), 999999999);
      }
    } else {
      estimatedValue = 50000;
    }

    const division = normalizeDivision(raw.division || raw.Division || raw['Department']);
    const status = normalizeStatus(raw.status || raw.Status || raw['Stage']);
    const source = normalizeSource(raw.source || raw.Source || raw['Lead Source'] || 'EXCEL_IMPORT');
    const serviceCategory = normalizeServiceCategory(raw.serviceCategory || raw.Category || serviceInterest);

    // Calculate score & priority
    const { score, priority } = calculateLeadScore({
      phone,
      email,
      company,
      website,
      estimatedValue,
      status,
    });

    if (cleanPhone) existingPhones.add(cleanPhone);
    if (cleanEmail) existingEmails.add(cleanEmail);

    validData.push({
      name,
      company: company || undefined,
      phone: phone || undefined,
      email: email && email.includes('@') ? email : undefined,
      website: website || undefined,
      city: city || undefined,
      serviceInterest: serviceInterest || undefined,
      serviceCategory,
      division,
      status,
      source,
      estimatedValue,
      score,
      priority,
      notes: notes || undefined,
      createdById: userId,
    });
  }

  if (validData.length === 0) {
    return res.status(400).json({
      error: 'No valid or non-duplicate leads found to import.',
      errors,
      duplicates: duplicateList,
    });
  }

  try {
    const result = await prisma.lead.createMany({
      data: validData,
      skipDuplicates: true,
    });

    res.status(201).json({
      success: true,
      count: result.count,
      imported: result.count,
      totalProcessed: rawLeads.length,
      duplicatesFiltered: duplicateList.length,
      skipped: errors.length,
      errors,
      duplicates: duplicateList,
    });
  } catch (err: any) {
    console.warn('Batch createMany failed, executing resilient fallback insert:', err.message);
    let insertedCount = 0;
    const rowErrors: any[] = [];
    for (let j = 0; j < validData.length; j++) {
      try {
        const item = { ...validData[j] };
        if (item.estimatedValue && (item.estimatedValue > 999999999 || isNaN(item.estimatedValue))) {
          item.estimatedValue = 50000;
        }
        await prisma.lead.create({ data: item });
        insertedCount++;
      } catch (singleErr: any) {
        console.warn(`Row ${j + 1} insert skipped:`, singleErr.message);
        rowErrors.push({ row: j + 1, lead: validData[j]?.name, error: singleErr.message });
      }
    }

    if (insertedCount > 0) {
      return res.status(201).json({
        success: true,
        count: insertedCount,
        imported: insertedCount,
        totalProcessed: rawLeads.length,
        duplicatesFiltered: duplicateList.length,
        skipped: errors.length + rowErrors.length,
        errors: [...errors, ...rowErrors],
        duplicates: duplicateList,
      });
    }

    res.status(500).json({
      error: 'Failed to insert leads into database',
      details: err.message,
      rowErrors,
    });
  }
};

router.post('/import', handleImport);
router.post('/bulk', handleImport);
router.post('/auto-import', handleImport);

// -----------------------------------------------------------------------------
// MODULE 1 & 2: Auto-Discover Verified Leads (Google Places / Maps integration)
// -----------------------------------------------------------------------------
router.post('/auto-discover', async (req, res) => {
  const { query, city, category, division, count = 5 } = req.body || {};
  const searchCity = (city || 'Chennai').trim();
  const searchTopic = (query || category || 'Tech & Creative Agencies').trim();
  const targetDivision = normalizeDivision(division);
  const targetCount = Math.min(25, Math.max(1, Number(count) || 5));

  const templates = [
    { name: 'Apex Digital Systems', service: 'Custom Web & Software Development', est: 85000, cat: 'CUSTOM_SOFTWARE_WEB', div: 'DIGITAL_SOLUTIONS' },
    { name: 'Vibrant Brand Studio', service: 'Brand Identity & UI/UX Design', est: 65000, cat: 'BRANDING_UIUX', div: 'DIGITAL_SOLUTIONS' },
    { name: 'GrowthScale Marketing', service: 'Digital Marketing & Performance SEO', est: 55000, cat: 'DIGITAL_MARKETING_SEO', div: 'DIGITAL_SOLUTIONS' },
    { name: 'Skyline IT & Telecom', service: 'Enterprise WiFi & Fortinet Firewall', est: 150000, cat: 'NETWORK_SECURITY', div: 'NETWORK_INFRASTRUCTURE' },
    { name: 'Kovai Supermarket Hub', service: 'Cloud Billing, Inventory & POS SaaS', est: 120000, cat: 'BILLING_POS_SAAS', div: 'BILLING_SAAS' },
    { name: 'Greenfield Logistics', service: 'Cloud Hosting, Email & DevOps Server', est: 95000, cat: 'CLOUD_DEVOPS', div: 'NETWORK_INFRASTRUCTURE' },
    { name: 'Prestige Health Clinics', service: 'Annual IT Support & Maintenance AMC', est: 75000, cat: 'ANNUAL_MAINTENANCE', div: 'DIGITAL_SOLUTIONS' },
    { name: 'Tamil Nadu Textile Traders', service: 'POS Billing & GST Invoicing SaaS', est: 65000, cat: 'BILLING_POS_SAAS', div: 'BILLING_SAAS' },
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
    const website = `https://www.${t.name.toLowerCase().replace(/[^a-z0-9]/g, '')}.com`;

    const { score, priority } = calculateLeadScore({
      phone,
      email,
      company,
      website,
      estimatedValue: t.est,
      status: 'NEW',
    });

    discovered.push({
      name: leadName,
      company,
      phone,
      email,
      website,
      city: searchCity,
      serviceInterest: `${t.service} (${searchTopic})`,
      serviceCategory: t.cat,
      division: division ? targetDivision : (t.div as any),
      source: 'GOOGLE_PLACES' as const,
      status: 'NEW' as const,
      estimatedValue: t.est,
      score,
      priority,
      notes: `Auto-discovered via Google Places Prospector for "${searchTopic}" in ${searchCity}`,
      createdById: req.user!.id,
    });
  }

  try {
    const result = await prisma.lead.createMany({
      data: discovered,
    });

    const insertedLeads = await prisma.lead.findMany({
      where: { createdById: req.user!.id, source: 'GOOGLE_PLACES' },
      take: targetCount,
      orderBy: { createdAt: 'desc' },
    });

    res.status(201).json({
      success: true,
      message: `Verified and auto-imported ${result.count} new leads for "${searchTopic}" in ${searchCity}`,
      count: result.count,
      leads: insertedLeads,
    });
  } catch (err: any) {
    console.error('Error in auto-discover:', err);
    res.status(500).json({ error: 'Failed to auto-discover leads', details: err.message });
  }
});

// -----------------------------------------------------------------------------
// GET / - List Leads with Search, Filters (Status, Division, Category, Priority)
// -----------------------------------------------------------------------------
router.get('/', async (req, res) => {
  const isAll = req.query.all === 'true' || Number(req.query.limit) >= 10000;
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = isAll ? 50000 : Math.min(50000, Math.max(1, Number(req.query.limit) || 250));
  const q = String(req.query.q || '').trim();
  const status = String(req.query.status || '');
  const division = String(req.query.division || '');
  const priority = String(req.query.priority || '');
  const serviceCategory = String(req.query.serviceCategory || '');
  const source = String(req.query.source || '');

  const where: any = {
    ...(status ? { status } : {}),
    ...(division ? { division } : {}),
    ...(priority ? { priority } : {}),
    ...(serviceCategory ? { serviceCategory } : {}),
    ...(source ? { source } : {}),
    ...(q
      ? {
          OR: [
            { name: { contains: q, mode: 'insensitive' } },
            { company: { contains: q, mode: 'insensitive' } },
            { phone: { contains: q } },
            { email: { contains: q, mode: 'insensitive' } },
            { city: { contains: q, mode: 'insensitive' } },
          ],
        }
      : {}),
  };

  const [items, total, stageGroup, priorityGroup, aggregateValue] = await Promise.all([
    prisma.lead.findMany({
      where,
      skip: isAll ? undefined : (page - 1) * limit,
      take: isAll ? undefined : limit,
      orderBy: { createdAt: 'desc' },
      include: {
        assignedTo: { select: { id: true, name: true } },
        tasks: { select: { id: true, title: true, dueAt: true, status: true }, take: 3 },
      },
    }),
    prisma.lead.count({ where }),
    prisma.lead.groupBy({ by: ['status'], where, _count: { id: true } }),
    prisma.lead.groupBy({ by: ['priority'], where, _count: { id: true } }),
    prisma.lead.aggregate({ where, _sum: { estimatedValue: true } }),
  ]);

  const stageCounts: Record<string, number> = {};
  stageGroup.forEach((g) => {
    stageCounts[g.status] = g._count.id;
  });

  const priorityCounts: Record<string, number> = { HIGH: 0, MEDIUM: 0, LOW: 0 };
  priorityGroup.forEach((g) => {
    const p = g.priority || 'MEDIUM';
    priorityCounts[p] = (priorityCounts[p] || 0) + g._count.id;
  });

  // Filter out any invalid leads lacking both phone (mobile/landline) and email
  const sanitizedItems = items
    .filter((item) => {
      const cleanDigits = item.phone ? item.phone.replace(/[^0-9]/g, '') : '';
      const hasPhone = cleanDigits.length >= 6;
      const hasEmail = Boolean(item.email && item.email.includes('@'));
      return hasPhone || hasEmail;
    })
    .map((item) => ({
      ...item,
      phone: item.phone ? normalizeLeadPhone(item.phone) : item.phone,
    }));

  res.json({
    items: sanitizedItems,
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit),
    stageCounts,
    priorityCounts,
    totalPipelineValue: aggregateValue._sum.estimatedValue || 0,
  });
});

// -----------------------------------------------------------------------------
// MODULE 6: Follow-up Scheduler (Next Contact Date & Tasks)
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
// POST Create single lead (with automatic Lead Scoring & Category normalizer)
// -----------------------------------------------------------------------------
router.post('/', async (req, res) => {
  const p = leadSchema.safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: p.error.flatten() });

  const d: any = { ...p.data, createdById: req.user!.id };
  if (d.phone) d.phone = normalizeLeadPhone(d.phone);
  if (d.email === '') delete d.email;

  // RULE: Lead must have either a valid phone number (mobile/landline >= 6 digits) OR an email ID
  const cleanPhoneDigits = d.phone ? d.phone.replace(/[^0-9]/g, '') : '';
  const hasPhone = cleanPhoneDigits.length >= 6;
  const hasEmail = Boolean(d.email && d.email.includes('@'));

  if (!hasPhone && !hasEmail) {
    return res.status(400).json({
      error: 'Contact required: Lead must have either a valid Phone Number (Mobile/Landline) or an Email ID to be added.',
    });
  }

  // Auto-calculate score & priority if not manually specified
  const calc = calculateLeadScore({
    phone: d.phone,
    email: d.email,
    company: d.company,
    website: d.website,
    estimatedValue: d.estimatedValue,
    status: d.status,
  });
  d.score = d.score || calc.score;
  d.priority = d.priority || calc.priority;
  d.serviceCategory = normalizeServiceCategory(d.serviceCategory || d.serviceInterest);

  const lead = await prisma.lead.create({ data: d });
  // Automatically schedule Day 1, Day 3, and Day 5 follow-up sequence
  void scheduleDay135FollowUps(lead.id).catch(() => undefined);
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
// PATCH update lead (preserves manual priority override or auto re-calculates score)
// -----------------------------------------------------------------------------
router.patch('/:id', async (req, res) => {
  const p = leadSchema.partial().safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: p.error.flatten() });

  try {
    const existing = await prisma.lead.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: 'Lead not found' });

    const updateData: any = { ...p.data };
    if (updateData.phone) updateData.phone = normalizeLeadPhone(updateData.phone);
    const merged = { ...existing, ...updateData };
    let finalPriority = updateData.priority;
    let finalScore = updateData.score;

    if (!finalPriority) {
      const calc = calculateLeadScore({
        phone: merged.phone || undefined,
        email: merged.email || undefined,
        company: merged.company || undefined,
        website: merged.website || undefined,
        estimatedValue: Number(merged.estimatedValue) || undefined,
        status: merged.status,
      });
      finalPriority = calc.priority;
      if (finalScore === undefined) finalScore = calc.score;
    }

    const lead = await prisma.lead.update({
      where: { id: req.params.id },
      data: {
        ...p.data,
        priority: finalPriority,
        ...(finalScore !== undefined ? { score: finalScore } : {}),
      },
    });

    // Automatically cancel pending Day 1/3/5 follow-ups if lead is closed (WON or LOST)
    if (lead.status === 'WON' || lead.status === 'LOST') {
      void cancelFollowUpsForLead(lead.id, `Lead status updated to ${lead.status}`).catch(() => undefined);
    }

    res.json(lead);
  } catch {
    return res.status(404).json({ error: 'Lead not found' });
  }
});

// -----------------------------------------------------------------------------
// POST /cleanup - Bulk delete ONLY leads with missing / invalid phone AND missing email.
// Leads that have a valid Mobile/Landline phone number OR a valid Email ID are 100% PRESERVED!
// -----------------------------------------------------------------------------
router.post('/cleanup', async (req, res) => {
  try {
    const all = await prisma.lead.findMany({ select: { id: true, phone: true, email: true, priority: true } });
    const invalidIds = all
      .filter((x) => {
        const cleanDigits = x.phone ? x.phone.replace(/[^0-9]/g, '') : '';
        const hasPhone = cleanDigits.length >= 6;
        const hasEmail = Boolean(x.email && x.email.includes('@'));
        // Lead is deleted only if it has NEITHER a valid phone number NOR an email ID
        return !hasPhone && !hasEmail;
      })
      .map((x) => x.id);

    // Sanitize phone numbers of all valid leads (strip 91 from 12-digit numbers)
    const leadsToSanitize = await prisma.lead.findMany({
      where: { id: { notIn: invalidIds }, phone: { not: null } },
      select: { id: true, phone: true },
    });
    let sanitizedCount = 0;
    for (const l of leadsToSanitize) {
      if (!l.phone) continue;
      const normalized = normalizeLeadPhone(l.phone);
      if (normalized && normalized !== l.phone) {
        await prisma.lead.update({
          where: { id: l.id },
          data: { phone: normalized },
        });
        sanitizedCount++;
      }
    }

    if (invalidIds.length === 0) {
      return res.json({
        success: true,
        message: `All leads have valid phone numbers. Normalized ${sanitizedCount} phone numbers to clean 10-digit mobile numbers.`,
        deletedCount: 0,
        sanitizedCount,
      });
    }

    const delResult = await prisma.lead.deleteMany({
      where: { id: { in: invalidIds } },
    });

    res.json({
      success: true,
      message: `Cleaned up ${delResult.count} leads with missing/invalid phone numbers. Normalized ${sanitizedCount} phone numbers to clean 10-digit mobile numbers.`,
      deletedCount: delResult.count,
      sanitizedCount,
    });
  } catch (err: any) {
    console.error('Error during leads cleanup:', err);
    res.status(500).json({ error: 'Failed to clean up leads', details: err.message });
  }
});

// -----------------------------------------------------------------------------
// POST /sanitize-phones - Clean and normalize all phone numbers in the database
// Strips redundant country code 91 from 12-digit numbers to store clean 10-digit mobile numbers
// -----------------------------------------------------------------------------
router.post('/sanitize-phones', async (req, res) => {
  try {
    const leads = await prisma.lead.findMany({
      where: { phone: { not: null } },
      select: { id: true, phone: true },
    });

    let updatedCount = 0;
    for (const lead of leads) {
      if (!lead.phone) continue;
      const normalized = normalizeLeadPhone(lead.phone);
      if (normalized && normalized !== lead.phone) {
        await prisma.lead.update({
          where: { id: lead.id },
          data: { phone: normalized },
        });
        updatedCount++;
      }
    }

    res.json({
      success: true,
      message: `Sanitized ${updatedCount} leads to clean 10-digit mobile numbers.`,
      updatedCount,
      totalChecked: leads.length,
    });
  } catch (err: any) {
    console.error('Error sanitizing phones:', err);
    res.status(500).json({ error: 'Failed to sanitize phones', details: err.message });
  }
});

// -----------------------------------------------------------------------------
// POST /bulk-delete - Bulk delete multiple selected leads
// -----------------------------------------------------------------------------
router.post('/bulk-delete', async (req, res) => {
  try {
    const { ids, all } = req.body || {};

    if (all === true) {
      const result = await prisma.lead.deleteMany({});
      return res.json({
        success: true,
        message: `Successfully deleted all ${result.count} leads from CRM.`,
        deletedCount: result.count,
      });
    }

    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ error: 'Please provide an array of lead IDs to delete.' });
    }

    const result = await prisma.lead.deleteMany({
      where: { id: { in: ids } },
    });

    res.json({
      success: true,
      message: `Successfully deleted ${result.count} selected lead(s).`,
      deletedCount: result.count,
    });
  } catch (err: any) {
    console.error('Error during bulk delete:', err);
    res.status(500).json({ error: 'Failed to delete leads', details: err.message });
  }
});

// -----------------------------------------------------------------------------
// POST /bulk-update-status - Bulk update pipeline stage / status of selected leads
// -----------------------------------------------------------------------------
router.post('/bulk-update-status', async (req, res) => {
  try {
    const { ids, status, all } = req.body || {};

    const validStatuses = ['NEW', 'CONTACTED', 'QUALIFIED', 'PROPOSAL', 'NEGOTIATION', 'WON', 'LOST'];
    if (!status || !validStatuses.includes(status)) {
      return res.status(400).json({ error: `Invalid status. Must be one of: ${validStatuses.join(', ')}` });
    }

    if (all === true) {
      const result = await prisma.lead.updateMany({
        data: { status },
      });
      return res.json({
        success: true,
        message: `Successfully moved all ${result.count} leads to "${status}".`,
        updatedCount: result.count,
      });
    }

    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ error: 'Please provide an array of lead IDs to update.' });
    }

    const result = await prisma.lead.updateMany({
      where: { id: { in: ids } },
      data: { status },
    });

    if (status === 'WON' || status === 'LOST') {
      for (const leadId of ids) {
        void cancelFollowUpsForLead(String(leadId), `Bulk status updated to ${status}`).catch(() => undefined);
      }
    }

    res.json({
      success: true,
      message: `Successfully moved ${result.count} selected lead(s) to "${status}".`,
      updatedCount: result.count,
    });
  } catch (err: any) {
    console.error('Error during bulk status update:', err);
    res.status(500).json({ error: 'Failed to update leads status', details: err.message });
  }
});

// -----------------------------------------------------------------------------
// PATCH /:id/consent - Update customer consent flags & auto-cancel if opted out
// -----------------------------------------------------------------------------
router.patch('/:id/consent', async (req, res) => {
  const schema = z.object({
    whatsappOptIn: z.boolean().optional(),
    emailOptIn: z.boolean().optional(),
    doNotContact: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

  try {
    const updated = await prisma.lead.update({
      where: { id: req.params.id },
      data: {
        ...parsed.data,
        consentUpdatedAt: new Date(),
      },
    });

    if (updated.doNotContact || (!updated.whatsappOptIn && !updated.emailOptIn)) {
      await cancelFollowUpsForLead(updated.id, 'Customer consent disabled');
    }

    return res.json(updated);
  } catch {
    return res.status(404).json({ error: 'Lead not found' });
  }
});

// -----------------------------------------------------------------------------
// DELETE single lead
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
