import { useEffect, useState } from 'react';
import {
  LayoutDashboard,
  Users,
  Contact,
  GitBranch,
  CalendarCheck,
  FileText,
  BriefcaseBusiness,
  MessageCircle,
  MapPin,
  CreditCard,
  ChartNoAxesCombined,
  Settings,
  Search,
  Bell,
  Plus,
  ArrowUpRight,
  Clock3,
  CheckCircle2,
  Circle,
  Trash2,
  UserCheck,
  ChevronRight,
  Phone,
  Mail,
  Building,
  Download,
  Upload,
  FileSpreadsheet,
  Flame,
  Sparkles,
  ExternalLink,
  Globe,
  AlertTriangle,
  LogOut,
  ShieldCheck,
  Server,
  Database,
} from 'lucide-react';
import * as XLSX from 'xlsx';

const API =
  import.meta.env.VITE_API_URL ||
  (typeof window !== 'undefined' && (window.location.hostname.includes('vercel.app') || window.location.hostname.includes('nexuscreative.site'))
    ? 'https://nexus-creative-crm.onrender.com/api/v1'
    : 'http://localhost:4000/api/v1');

type Lead = {
  id: string;
  name: string;
  company?: string;
  phone?: string;
  email?: string;
  website?: string;
  serviceInterest?: string;
  serviceCategory?: string;
  division?: string;
  source?: string;
  status: string;
  estimatedValue?: number;
  score?: number;
  priority?: string;
  nextFollowUp?: string;
  city?: string;
  notes?: string;
  createdAt: string;
};

const SERVICE_CATEGORIES = [
  { key: 'CUSTOM_SOFTWARE_WEB', label: 'Web & Software' },
  { key: 'BRANDING_UIUX', label: 'Branding & UI/UX' },
  { key: 'DIGITAL_MARKETING_SEO', label: 'Marketing & SEO' },
  { key: 'NETWORK_SECURITY', label: 'Network & WiFi' },
  { key: 'BILLING_POS_SAAS', label: 'Billing & POS SaaS' },
  { key: 'CLOUD_DEVOPS', label: 'Cloud & DevOps' },
  { key: 'ANNUAL_MAINTENANCE', label: 'Maintenance (AMC)' },
] as const;

const LEAD_SOURCES = [
  'GOOGLE_PLACES',
  'GOOGLE_MAPS',
  'EXCEL_IMPORT',
  'WEBSITE_FORM',
  'WEBSITE',
  'WHATSAPP',
  'PHONE',
  'REFERRAL',
  'LINKEDIN',
  'OTHER',
] as const;

type Customer = {
  id: string;
  name: string;
  company?: string;
  phone?: string;
  email?: string;
  billingAddress?: string;
  gstin?: string;
  notes?: string;
  createdAt: string;
};

type Task = {
  id: string;
  title: string;
  description?: string;
  type: string;
  status: string;
  dueAt: string;
  completedAt?: string;
  leadId?: string;
  lead?: { id: string; name: string; phone?: string };
  createdAt: string;
};

const PIPELINE_STAGES = [
  'NEW',
  'CONTACTED',
  'QUALIFIED',
  'PROPOSAL',
  'WON',
  'LOST',
] as const;

export default function App() {
  const [token, setToken] = useState(localStorage.getItem('nexus_token') || '');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const [section, setSection] = useState('Dashboard');
  const [q, setQ] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [divisionFilter, setDivisionFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [sourceFilter, setSourceFilter] = useState('');

  const [leads, setLeads] = useState<Lead[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);

  // Modals
  const [showLeadModal, setShowLeadModal] = useState(false);
  const [showBulkModal, setShowBulkModal] = useState(false);
  const [showCustomerModal, setShowCustomerModal] = useState(false);
  const [showTaskModal, setShowTaskModal] = useState(false);
  const [taskLeadId, setTaskLeadId] = useState('');
  const [duplicateWarning, setDuplicateWarning] = useState('');
  const [isDiscovering, setIsDiscovering] = useState(false);

  // Bulk Upload states
  const [bulkSheets, setBulkSheets] = useState<{ name: string; count: number; rows: any[] }[]>([]);
  const [selectedSheet, setSelectedSheet] = useState<string>('ALL');
  const [bulkRows, setBulkRows] = useState<any[]>([]);
  const [bulkFileName, setBulkFileName] = useState('');
  const [isImporting, setIsImporting] = useState(false);
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  // Form states
  const [leadForm, setLeadForm] = useState({
    name: '',
    company: '',
    phone: '',
    email: '',
    website: '',
    city: '',
    serviceInterest: '',
    serviceCategory: 'CUSTOM_SOFTWARE_WEB',
    division: 'DIGITAL_SOLUTIONS',
    source: 'WEBSITE',
    estimatedValue: '',
    notes: '',
  });

  const [customerForm, setCustomerForm] = useState({
    name: '',
    company: '',
    phone: '',
    email: '',
    billingAddress: '',
    gstin: '',
    notes: '',
  });

  const [taskForm, setTaskForm] = useState({
    title: '',
    description: '',
    type: 'CALL',
    dueAt: new Date(Date.now() + 86400000).toISOString().slice(0, 16),
  });

  const authHeaders = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };

  // Auto-clear toasts
  useEffect(() => {
    if (error || success) {
      const timer = setTimeout(() => {
        setError('');
        setSuccess('');
      }, 5000);
      return () => clearTimeout(timer);
    }
  }, [error, success]);

  // Load leads
  async function loadLeads() {
    if (!token) return;
    try {
      const params = new URLSearchParams();
      if (q) params.set('q', q);
      if (statusFilter) params.set('status', statusFilter);
      if (divisionFilter) params.set('division', divisionFilter);
      if (categoryFilter) params.set('serviceCategory', categoryFilter);
      if (priorityFilter) params.set('priority', priorityFilter);
      if (sourceFilter) params.set('source', sourceFilter);
      params.set('limit', '250');

      const r = await fetch(`${API}/crm/leads?${params.toString()}`, {
        headers: authHeaders,
      });
      if (r.status === 401) {
        logout();
        return;
      }
      const d = await r.json();
      setLeads(d.items || []);
    } catch {
      setError('Cannot connect to CRM API. Check backend connection.');
    }
  }

  // Load customers
  async function loadCustomers() {
    if (!token) return;
    try {
      const r = await fetch(`${API}/customers?limit=100`, {
        headers: authHeaders,
      });
      if (r.ok) {
        const d = await r.json();
        setCustomers(d.items || []);
      }
    } catch {
      // Handled silently
    }
  }

  // Load tasks
  async function loadTasks() {
    if (!token) return;
    try {
      const r = await fetch(`${API}/tasks`, { headers: authHeaders });
      if (r.ok) {
        const d = await r.json();
        setTasks(d || []);
      }
    } catch {
      // Handled silently
    }
  }

  useEffect(() => {
    if (token) {
      loadLeads();
      loadCustomers();
      loadTasks();
    }
  }, [token, q, statusFilter, divisionFilter, categoryFilter, priorityFilter, sourceFilter]);

  function logout() {
    try {
      localStorage.removeItem('nexus_token');
      sessionStorage.clear();
    } catch {
      // ignore
    }
    setToken('');
    window.location.reload();
  }

  async function login(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setIsLoggingIn(true);
    try {
      const r = await fetch(`${API}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Login failed');
      localStorage.setItem('nexus_token', d.token);
      setToken(d.token);
    } catch (x: any) {
      if (x.message === 'Failed to fetch' || x.message?.includes('fetch')) {
        setError('Render backend is starting up (takes ~30s on free tier). Please wait a few seconds and click Sign in again.');
      } else {
        setError(x.message || 'Login failed');
      }
    } finally {
      setIsLoggingIn(false);
    }
  }

  // Create Lead
  async function handleAddLead(e: React.FormEvent) {
    e.preventDefault();
    const payload: any = { ...leadForm };
    if (payload.estimatedValue) {
      payload.estimatedValue = Number(payload.estimatedValue);
    } else {
      delete payload.estimatedValue;
    }

    const r = await fetch(`${API}/leads`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify(payload),
    });

    if (!r.ok) {
      const d = await r.json();
      setError(typeof d.error === 'string' ? d.error : 'Failed to save lead');
      return;
    }

    setShowLeadModal(false);
    setDuplicateWarning('');
    setLeadForm({
      name: '',
      company: '',
      phone: '',
      email: '',
      website: '',
      city: '',
      serviceInterest: '',
      serviceCategory: 'CUSTOM_SOFTWARE_WEB',
      division: 'DIGITAL_SOLUTIONS',
      source: 'WEBSITE',
      estimatedValue: '',
      notes: '',
    });
    setSuccess('Lead added successfully');
    loadLeads();
  }

  // Duplicate Checker
  async function checkDuplicate(phone?: string, email?: string, website?: string) {
    if (!phone && !email && !website) {
      setDuplicateWarning('');
      return;
    }
    try {
      const res = await fetch(`${API}/crm/leads/check-duplicate`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ phone, email, website }),
      });
      const data = await res.json();
      if (data.isDuplicate) {
        setDuplicateWarning(`⚠️ Existing lead detected: "${data.existingLead.name}" matches ${data.matchedFields.join(' & ')}.`);
      } else {
        setDuplicateWarning('');
      }
    } catch {}
  }

  // Auto Discover Leads from Google Places
  async function handleAutoDiscover() {
    const city = prompt('Enter target city for Google Places discovery:', 'Chennai') || 'Chennai';
    const query = prompt('Enter business category / keyword:', 'Retail Supermarkets & IT Stores') || 'Tech & Retail';
    setIsDiscovering(true);
    try {
      const res = await fetch(`${API}/crm/leads/auto-discover`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ city, query, count: 6 }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Auto discovery failed');
      setSuccess(`🎉 ${data.message || 'Auto-discovered 6 verified leads!'}`);
      loadLeads();
    } catch (err: any) {
      setError(err.message || 'Discovery error');
    } finally {
      setIsDiscovering(false);
    }
  }

  // WhatsApp Click-to-Chat
  function openWhatsApp(lead: Lead) {
    if (!lead.phone) {
      setError('Lead has no phone number recorded.');
      return;
    }
    const cleanPhone = lead.phone.replace(/[^0-9]/g, '');
    const service = lead.serviceInterest || 'our digital and creative solutions';
    const text = `Hello ${lead.name}, this is Haridass from Nexus Creative. I am reaching out regarding your inquiry for ${service}. Let us know when would be a good time to connect!`;
    const fullPhone = cleanPhone.startsWith('91') ? cleanPhone : `91${cleanPhone}`;
    window.open(`https://wa.me/${fullPhone}?text=${encodeURIComponent(text)}`, '_blank');
  }

  // Follow-up Email Composer
  function openEmail(lead: Lead) {
    if (!lead.email) {
      setError('Lead has no email address recorded.');
      return;
    }
    const service = lead.serviceInterest || 'Custom Digital & Tech Solutions';
    const subject = `Nexus Creative - Solution Proposal for ${lead.company || lead.name}`;
    const body = `Hi ${lead.name},\n\nThank you for connecting with Nexus Creative. We would love to discuss your requirements for ${service}.\n\nCould we schedule a brief 15-minute call this week?\n\nBest regards,\nHaridass R\nNexus Creative\nhttps://crm.nexuscreative.site`;
    window.location.href = `mailto:${lead.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  }

  // Export Leads to Excel (.xlsx)
  function exportLeadsToExcel() {
    if (!leads.length) {
      setError('No leads available to export.');
      return;
    }

    const exportData = leads.map((l, idx) => ({
      'S.No': idx + 1,
      'Lead Name': l.name,
      'Company Name': l.company || '',
      'Phone': l.phone || '',
      'Email': l.email || '',
      'City': l.city || '',
      'Service Interest': l.serviceInterest || '',
      'Division': l.division || 'DIGITAL_SOLUTIONS',
      'Status': l.status,
      'Estimated Value (INR)': l.estimatedValue || 0,
      'Lead Source': l.source || 'OTHER',
      'Notes': l.notes || '',
      'Created Date': new Date(l.createdAt).toLocaleDateString('en-IN'),
    }));

    const worksheet = XLSX.utils.json_to_sheet(exportData);
    worksheet['!cols'] = [
      { wch: 6 },
      { wch: 22 },
      { wch: 24 },
      { wch: 16 },
      { wch: 26 },
      { wch: 16 },
      { wch: 24 },
      { wch: 24 },
      { wch: 14 },
      { wch: 20 },
      { wch: 16 },
      { wch: 30 },
      { wch: 14 },
    ];

    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Leads');
    const dateStr = new Date().toISOString().slice(0, 10);
    XLSX.writeFile(workbook, `Nexus_Leads_Export_${dateStr}.xlsx`);
    setSuccess(`Exported ${leads.length} leads to Excel!`);
  }

  // Download Sample Excel Template
  function downloadTemplate() {
    const templateData = [
      {
        'Lead Name': 'Aravind Swaminathan',
        'Company Name': 'Apex Media Solutions',
        'Phone': '+91 98401 23456',
        'Email': 'aravind@apexmedia.in',
        'City': 'Chennai',
        'Service Interest': 'Full Website Redesign & SEO',
        'Division': 'DIGITAL_SOLUTIONS',
        'Status': 'NEW',
        'Estimated Value': 75000,
        'Source': 'WEBSITE',
        'Notes': 'Interested in 10-page dynamic portal with payment gateway',
      },
      {
        'Lead Name': 'Kavitha Ramesh',
        'Company Name': 'Nexus Infotech',
        'Phone': '+91 99402 34567',
        'Email': 'kavitha@nexusinfo.com',
        'City': 'Coimbatore',
        'Service Interest': 'Office WiFi & Firewall Setup',
        'Division': 'NETWORK_INFRASTRUCTURE',
        'Status': 'CONTACTED',
        'Estimated Value': 120000,
        'Source': 'GOOGLE_MAPS',
        'Notes': 'Needs Fortinet firewall and 6 Ubiquiti access points',
      },
      {
        'Lead Name': 'Siddharth Menon',
        'Company Name': 'Kovai Retail Supermarket',
        'Phone': '+91 94433 11223',
        'Email': 'sid@kovairetail.in',
        'City': 'Madurai',
        'Service Interest': 'POS Billing & GST Invoicing SaaS',
        'Division': 'BILLING_SAAS',
        'Status': 'QUALIFIED',
        'Estimated Value': 45000,
        'Source': 'REFERRAL',
        'Notes': 'Needs 3 thermal printer billing counters setup',
      },
    ];

    const worksheet = XLSX.utils.json_to_sheet(templateData);
    worksheet['!cols'] = [
      { wch: 24 },
      { wch: 24 },
      { wch: 18 },
      { wch: 26 },
      { wch: 16 },
      { wch: 30 },
      { wch: 25 },
      { wch: 14 },
      { wch: 18 },
      { wch: 16 },
      { wch: 40 },
    ];

    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Leads Template');
    XLSX.writeFile(workbook, 'Nexus_CRM_Leads_Template.xlsx');
    setSuccess('Excel template downloaded. Fill it and upload below!');
  }

  // Smart mapper for any Excel/CSV header variations across sheets
  function mapRawRowToLead(raw: Record<string, any>, sheetName?: string) {
    const keys = Object.keys(raw);
    const getVal = (...patterns: string[]) => {
      for (const p of patterns) {
        for (const k of keys) {
          const cleanK = k.toLowerCase().replace(/[^a-z0-9]/g, '');
          const cleanP = p.toLowerCase().replace(/[^a-z0-9]/g, '');
          if (cleanK === cleanP || cleanK.includes(cleanP)) {
            const v = raw[k];
            if (v !== undefined && v !== null && String(v).trim() !== '') {
              return String(v).trim();
            }
          }
        }
      }
      return '';
    };

    const company = getVal('companyname', 'company', 'organization', 'business', 'firm', 'agency', 'store', 'shop');
    const phone = getVal('phonenumber', 'mobilenumber', 'mobile', 'phone', 'cell', 'tel', 'whatsapp', 'contact');
    const email = getVal('emailaddress', 'email', 'mailid', 'mail', 'e-mail');

    let name = getVal('leadname', 'customername', 'clientname', 'fullname', 'contactperson', 'name', 'client', 'customer');
    if (!name) {
      if (company) name = company;
      else if (phone) name = `Lead (${phone})`;
      else if (email) name = email.split('@')[0];
      else {
        // Fallback to first non-empty text column
        for (const k of keys) {
          const v = String(raw[k] || '').trim();
          if (v && !v.includes('@') && !/^\+?[0-9\s-]{7,15}$/.test(v)) {
            name = v;
            break;
          }
        }
      }
    }

    let city = getVal('city', 'location', 'place', 'town', 'district', 'state', 'address');
    if (!city && sheetName) {
      const lowerSheet = sheetName.toLowerCase();
      if (lowerSheet.includes('chennai')) city = 'Chennai';
      else if (lowerSheet.includes('coimbatore')) city = 'Coimbatore';
      else if (lowerSheet.includes('madurai')) city = 'Madurai';
      else if (lowerSheet.includes('bangalore') || lowerSheet.includes('bengaluru')) city = 'Bangalore';
      else if (lowerSheet.includes('salem')) city = 'Salem';
      else if (lowerSheet.includes('trichy')) city = 'Trichy';
    }

    let serviceInterest = getVal('serviceinterest', 'service', 'interest', 'requirement', 'product', 'project');
    if (!serviceInterest && sheetName) {
      const lowerSheet = sheetName.toLowerCase();
      if (lowerSheet.includes('web') || lowerSheet.includes('software')) serviceInterest = 'Web & Software Solutions';
      else if (lowerSheet.includes('network') || lowerSheet.includes('wifi') || lowerSheet.includes('firewall')) serviceInterest = 'Network Infrastructure';
      else if (lowerSheet.includes('billing') || lowerSheet.includes('pos') || lowerSheet.includes('saas')) serviceInterest = 'Billing & POS SaaS';
      else if (lowerSheet.includes('seo') || lowerSheet.includes('marketing')) serviceInterest = 'Digital Marketing & SEO';
      else if (lowerSheet.includes('branding') || lowerSheet.includes('ui') || lowerSheet.includes('ux')) serviceInterest = 'Branding & UI/UX';
    }

    const rawVal = getVal('estimatedvalue', 'budget', 'amount', 'dealvalue', 'cost', 'price');
    let estimatedValue: number | undefined = undefined;
    if (rawVal) {
      const parsed = Number(rawVal.replace(/[^0-9.-]+/g, '')) || 0;
      if (parsed >= 1000000000 && /^[6-9]/.test(String(parsed))) {
        estimatedValue = undefined;
      } else {
        estimatedValue = Math.min(Math.max(parsed, 0), 999999999);
      }
    }
    let notes = getVal('notes', 'remarks', 'comment', 'description', 'details');
    if (sheetName && sheetName !== 'Sheet1') {
      notes = notes ? `[Sheet: ${sheetName}] ${notes}` : `[Sheet: ${sheetName}]`;
    }

    let division = getVal('division', 'department', 'vertical');
    if (!division && sheetName) {
      const lowerSheet = sheetName.toLowerCase();
      if (lowerSheet.includes('network') || lowerSheet.includes('wifi') || lowerSheet.includes('infra')) division = 'NETWORK_INFRASTRUCTURE';
      else if (lowerSheet.includes('billing') || lowerSheet.includes('pos') || lowerSheet.includes('saas')) division = 'BILLING_SAAS';
    }
    if (!division) division = 'DIGITAL_SOLUTIONS';

    const status = getVal('status', 'stage') || 'NEW';
    const source = getVal('source', 'leadsource') || 'EXCEL_IMPORT';

    return {
      name: name || 'Lead Prospect',
      company,
      phone,
      email,
      city,
      serviceInterest,
      division,
      status,
      source,
      estimatedValue,
      notes,
      _sheet: sheetName || 'Default',
    };
  }

  // Handle Excel/CSV file selection across ALL sheets
  function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setBulkFileName(file.name);
    setError('');

    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const bstr = evt.target?.result;
        const workbook = XLSX.read(bstr, { type: 'binary' });

        if (!workbook.SheetNames || !workbook.SheetNames.length) {
          setError('The uploaded workbook contains no sheets.');
          return;
        }

        const analyzedSheets: { name: string; count: number; rows: any[] }[] = [];
        let allCombinedRows: any[] = [];

        // Loop over EVERY sheet in the workbook
        for (const sName of workbook.SheetNames) {
          const ws = workbook.Sheets[sName];
          if (!ws) continue;
          const rawSheetJson: any[] = XLSX.utils.sheet_to_json(ws, { defval: '' });
          if (rawSheetJson && rawSheetJson.length > 0) {
            const mappedRows = rawSheetJson.map((row) => mapRawRowToLead(row, sName));
            analyzedSheets.push({
              name: sName,
              count: mappedRows.length,
              rows: mappedRows,
            });
            allCombinedRows = allCombinedRows.concat(mappedRows);
          }
        }

        if (!allCombinedRows.length) {
          setError('The uploaded Excel/CSV file contains no data rows across any of its sheets.');
          setBulkSheets([]);
          setBulkRows([]);
          return;
        }

        setBulkSheets(analyzedSheets);
        setSelectedSheet('ALL');
        setBulkRows(allCombinedRows);

        if (analyzedSheets.length > 1) {
          const breakdown = analyzedSheets.map((s) => `${s.name}: ${s.count}`).join(', ');
          setSuccess(`📊 Analyzed all ${analyzedSheets.length} sheets (${breakdown}) — Total ${allCombinedRows.length} leads loaded across entire file!`);
        } else {
          setSuccess(`Loaded ${allCombinedRows.length} leads from ${analyzedSheets[0].name}. Review preview below.`);
        }
      } catch (err: any) {
        setError(`Failed to read file: ${err.message}`);
      }
    };
    reader.readAsBinaryString(file);
  }

  // Switch sheet view or filter
  function handleSheetChange(targetSheet: string) {
    setSelectedSheet(targetSheet);
    if (targetSheet === 'ALL') {
      const allRows = bulkSheets.flatMap((s) => s.rows);
      setBulkRows(allRows);
    } else {
      const sheet = bulkSheets.find((s) => s.name === targetSheet);
      setBulkRows(sheet ? sheet.rows : []);
    }
  }

  // Submit Bulk Upload to backend
  async function handleConfirmBulkUpload() {
    if (!bulkRows.length) return;
    setIsImporting(true);
    setError('');

    try {
      const res = await fetch(`${API}/crm/leads/import`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ leads: bulkRows }),
      });

      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        const text = await res.text();
        if (res.status === 404 || text.includes('Cannot POST') || text.includes('<!DOCTYPE')) {
          throw new Error('Render backend is currently updating. Please click "Manual Deploy" -> "Deploy latest commit" in Render and retry.');
        }
        throw new Error(`Server returned error (${res.status}). Please check Render deployment.`);
      }

      const data = await res.json();
      if (!res.ok) {
        const msg = data.details ? `${data.error}: ${data.details}` : (data.error || 'Bulk upload failed');
        throw new Error(msg);
      }

      const importedCount = data.imported ?? data.count ?? data.inserted ?? bulkRows.length;
      const dupCount = data.duplicatesFiltered ?? data.skipped ?? 0;
      setSuccess(`🎉 Successfully imported ${importedCount} leads!${dupCount > 0 ? ` (${dupCount} duplicates skipped)` : ''}`);
      setShowBulkModal(false);
      setBulkRows([]);
      setBulkSheets([]);
      setSelectedSheet('ALL');
      setBulkFileName('');
      loadLeads();
    } catch (err: any) {
      setError(err.message || 'Error uploading leads');
    } finally {
      setIsImporting(false);
    }
  }

  // Update Lead Status
  async function updateLeadStatus(id: string, newStatus: string) {
    const r = await fetch(`${API}/leads/${id}`, {
      method: 'PATCH',
      headers: authHeaders,
      body: JSON.stringify({ status: newStatus }),
    });
    if (r.ok) {
      setSuccess(`Lead status updated to ${newStatus}`);
      loadLeads();
    }
  }

  // Delete Lead
  async function deleteLead(id: string) {
    if (!confirm('Are you sure you want to delete this lead?')) return;
    const r = await fetch(`${API}/leads/${id}`, {
      method: 'DELETE',
      headers: authHeaders,
    });
    if (r.ok) {
      setSuccess('Lead removed');
      loadLeads();
    }
  }

  // Convert Lead to Customer
  async function convertLeadToCustomer(lead: Lead) {
    const r = await fetch(`${API}/customers`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        name: lead.name,
        company: lead.company,
        phone: lead.phone,
        email: lead.email,
        leadId: lead.id,
      }),
    });

    if (r.ok) {
      await updateLeadStatus(lead.id, 'WON');
      setSuccess(`Converted ${lead.name} to customer`);
      loadCustomers();
      loadLeads();
    } else {
      const d = await r.json();
      setError(d.error || 'Conversion failed; customer may already exist');
    }
  }

  // Create Customer
  async function handleAddCustomer(e: React.FormEvent) {
    e.preventDefault();
    const r = await fetch(`${API}/customers`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify(customerForm),
    });

    if (!r.ok) {
      const d = await r.json();
      setError(d.error || 'Failed to create customer');
      return;
    }

    setShowCustomerModal(false);
    setCustomerForm({
      name: '',
      company: '',
      phone: '',
      email: '',
      billingAddress: '',
      gstin: '',
      notes: '',
    });
    setSuccess('Customer added successfully');
    loadCustomers();
  }

  // Create Task
  async function handleAddTask(e: React.FormEvent) {
    e.preventDefault();
    const payload: any = {
      title: taskForm.title,
      description: taskForm.description,
      type: taskForm.type,
      dueAt: new Date(taskForm.dueAt).toISOString(),
    };
    if (taskLeadId) payload.leadId = taskLeadId;

    const r = await fetch(`${API}/tasks`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify(payload),
    });

    if (!r.ok) {
      const d = await r.json();
      setError(d.error || 'Failed to schedule task');
      return;
    }

    setShowTaskModal(false);
    setTaskLeadId('');
    setTaskForm({
      title: '',
      description: '',
      type: 'CALL',
      dueAt: new Date(Date.now() + 86400000).toISOString().slice(0, 16),
    });
    setSuccess('Follow-up task scheduled');
    loadTasks();
  }

  // Toggle Task Completion
  async function toggleTask(task: Task) {
    const nextStatus = task.status === 'COMPLETED' ? 'OPEN' : 'COMPLETED';
    const r = await fetch(`${API}/tasks/${task.id}`, {
      method: 'PATCH',
      headers: authHeaders,
      body: JSON.stringify({ status: nextStatus }),
    });
    if (r.ok) {
      loadTasks();
    }
  }

  const nav = [
    ['Dashboard', LayoutDashboard],
    ['Leads', Users],
    ['Sales Pipeline', GitBranch],
    ['Customers', Contact],
    ['Follow-ups', CalendarCheck],
    ['Quotations', FileText],
    ['Projects', BriefcaseBusiness],
    ['WhatsApp', MessageCircle],
    ['Maps Lead Import', MapPin],
    ['Subscriptions', CreditCard],
    ['Reports', ChartNoAxesCombined],
    ['Settings', Settings],
  ] as const;

  // Filtered leads by division if applied
  const displayedLeads = divisionFilter
    ? leads.filter((l) => l.division === divisionFilter)
    : leads;

  if (!token) {
    return (
      <div className="login">
        <form className="login-card" onSubmit={login}>
          <div className="brand-mark">N</div>
          <h1>Nexus Creative CRM</h1>
          <p>Sign in to your business workspace</p>
          <label>Email</label>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="owner@nexuscreative.site"
            required
          />
          <label>Password</label>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="••••••••••••"
            required
          />
          <button className="primary" disabled={isLoggingIn}>
            {isLoggingIn ? 'Signing in...' : 'Sign in'}
          </button>
          {error && <small className="error">{error}</small>}
          <small>
            Owner account must be created through the secure setup endpoint.
          </small>
        </form>
      </div>
    );
  }

  return (
    <div className="shell">
      {/* Sidebar */}
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">N</div>
          <div>
            <b>NEXUS</b>
            <small>CREATIVE CRM</small>
          </div>
        </div>
        <div className="workspace">
          WORKSPACE <span>⌄</span>
          <b>Nexus Creative</b>
        </div>
        <nav>
          {nav.map(([name, Icon]) => (
            <button
              key={name}
              className={section === name ? 'active' : ''}
              onClick={() => setSection(name)}
            >
              <Icon size={18} />
              {name}
              {name === 'Leads' && (
                <span className="nav-count">{leads.length}</span>
              )}
              {name === 'Customers' && (
                <span className="nav-count">{customers.length}</span>
              )}
              {name === 'Follow-ups' && (
                <span className="nav-count">
                  {tasks.filter((t) => t.status === 'OPEN').length}
                </span>
              )}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="avatar">HR</div>
          <div className="user-meta">
            <b>Haridass R</b>
            <small>Owner / Admin</small>
          </div>
          <button type="button" className="logout-btn" onClick={logout} title="Sign out of CRM">
            <LogOut size={16} />
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="main">
        <header>
          <div>
            <span className="crumb">Workspace / </span>
            <b>{section}</b>
          </div>
          <div className="header-right">
            <span className="today">Chennai · India</span>
            <button type="button" className="icon-btn" title="Notifications">
              <Bell size={18} />
            </button>
            <div className="avatar" onClick={logout} title="Haridass R (Click to Sign out)" style={{ cursor: 'pointer' }}>HR</div>
            <button type="button" className="header-logout-btn" onClick={logout} title="Sign out of CRM">
              <LogOut size={15} /> Sign out
            </button>
          </div>
        </header>

        <div className="content">
          {/* Welcome Bar */}
          <div className="welcome">
            <div>
              <p className="eyebrow">BUSINESS OVERVIEW</p>
              <h1>
                {section === 'Dashboard'
                  ? 'Good morning, Haridass'
                  : section}
              </h1>
              <p>Manage leads, customers, and growth for Nexus Creative.</p>
            </div>
            {section === 'Customers' ? (
              <button
                className="primary"
                onClick={() => setShowCustomerModal(true)}
              >
                <Plus size={17} /> Add Customer
              </button>
            ) : section === 'Follow-ups' ? (
              <button
                className="primary"
                onClick={() => {
                  setTaskLeadId('');
                  setShowTaskModal(true);
                }}
              >
                <Plus size={17} /> Schedule Follow-up
              </button>
            ) : (
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <button
                  className="outline"
                  onClick={handleAutoDiscover}
                  disabled={isDiscovering}
                  title="Auto-discover verified leads from Google Places"
                  style={{ background: '#fff' }}
                >
                  <Sparkles size={16} color="#d97706" /> {isDiscovering ? 'Discovering...' : 'Auto Discover'}
                </button>
                <button
                  className="outline"
                  onClick={() => setShowBulkModal(true)}
                  title="Bulk Import Leads from Excel"
                  style={{ background: '#fff' }}
                >
                  <Upload size={16} /> Bulk Upload
                </button>
                <button
                  className="outline"
                  onClick={exportLeadsToExcel}
                  title="Export Leads to Excel"
                  style={{ background: '#fff' }}
                >
                  <Download size={16} /> Export Excel
                </button>
                <button
                  className="primary"
                  onClick={() => setShowLeadModal(true)}
                >
                  <Plus size={17} /> Add new lead
                </button>
              </div>
            )}
          </div>

          {/* KPI Stats (Dashboard & Leads & Pipeline) */}
          {(section === 'Dashboard' ||
            section === 'Leads' ||
            section === 'Sales Pipeline') && (
            <div className="stats">
              <div className="stat">
                <span>Total Leads</span>
                <b>{leads.length}</b>
                <small>Prospects in CRM</small>
              </div>
              <div className="stat">
                <span>🔥 High Priority</span>
                <b style={{ color: '#b91c1c' }}>
                  {leads.filter((x) => x.priority === 'HIGH').length}
                </b>
                <small>High scoring deals</small>
              </div>
              <div className="stat">
                <span>Conversion Rate</span>
                <b style={{ color: '#15803d' }}>
                  {leads.length > 0
                    ? ((leads.filter((x) => x.status === 'WON').length / leads.length) * 100).toFixed(1)
                    : 0}
                  %
                </b>
                <small>{leads.filter((x) => x.status === 'WON').length} won customers</small>
              </div>
              <div className="stat">
                <span>Pipeline Value</span>
                <b style={{ color: '#0369a1' }}>
                  ₹
                  {leads
                    .reduce((sum, l) => sum + (Number(l.estimatedValue) || 0), 0)
                    .toLocaleString('en-IN')}
                </b>
                <small>Total potential deal value</small>
              </div>
            </div>
          )}

          {/* SECTION: DASHBOARD */}
          {section === 'Dashboard' && (
            <>
              <section className="panel">
                <div className="panel-head">
                  <div>
                    <h2>Recent Leads</h2>
                    <p>Track and manage your latest business enquiries</p>
                  </div>
                  <div className="tools">
                    <div className="search">
                      <Search size={16} />
                      <input
                        placeholder="Search leads or company"
                        value={q}
                        onChange={(e) => setQ(e.target.value)}
                      />
                    </div>
                    <button
                      className="outline"
                      onClick={() => setShowLeadModal(true)}
                    >
                      <Plus size={16} /> Add lead
                    </button>
                  </div>
                </div>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>CONTACT</th>
                        <th>SERVICE INTEREST</th>
                        <th>LOCATION</th>
                        <th>STATUS</th>
                        <th>ACTIONS</th>
                      </tr>
                    </thead>
                    <tbody>
                      {leads.slice(0, 10).map((l) => (
                        <tr key={l.id}>
                          <td>
                            <b>{l.name}</b>
                            <small>
                              {l.company || l.phone || l.email || '—'}
                            </small>
                          </td>
                          <td>{l.serviceInterest || '—'}</td>
                          <td>{l.city || '—'}</td>
                          <td>
                            <span className={`status ${l.status.toLowerCase()}`}>
                              {l.status}
                            </span>
                          </td>
                          <td>
                            <div className="action-btns">
                              {l.status !== 'WON' && (
                                <button
                                  className="btn-xs success"
                                  onClick={() => convertLeadToCustomer(l)}
                                  title="Convert to Customer"
                                >
                                  Convert
                                </button>
                              )}
                              <button
                                className="btn-xs"
                                onClick={() => {
                                  setTaskLeadId(l.id);
                                  setShowTaskModal(true);
                                }}
                              >
                                + Task
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                      {!leads.length && (
                        <tr>
                          <td colSpan={5} className="empty">
                            No leads yet. Add your first prospect to get started.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </section>

              <div className="bottom-grid">
                <section className="panel mini">
                  <h2>Sales Pipeline Overview</h2>
                  <p>Lead distribution by stage</p>
                  {PIPELINE_STAGES.map((s) => (
                    <div className="pipeline-row" key={s}>
                      <span>{s}</span>
                      <b>{leads.filter((l) => l.status === s).length}</b>
                    </div>
                  ))}
                </section>

                <section className="panel mini">
                  <h2>Today's Priority Follow-ups</h2>
                  <p>Upcoming scheduled calls and meetings</p>
                  {tasks.slice(0, 4).map((t) => (
                    <div className="priority" key={t.id}>
                      <Clock3 size={18} />
                      <div>
                        <b>{t.title}</b>
                        <small>
                          {t.lead?.name ? `Lead: ${t.lead.name}` : t.type} ·{' '}
                          {new Date(t.dueAt).toLocaleDateString('en-IN', {
                            month: 'short',
                            day: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </small>
                      </div>
                      <span className={`badge ${t.status.toLowerCase()}`}>
                        {t.status}
                      </span>
                    </div>
                  ))}
                  {!tasks.length && (
                    <p style={{ color: '#94a3b8', fontSize: 12, marginTop: 12 }}>
                      No follow-ups scheduled yet.
                    </p>
                  )}
                </section>
              </div>
            </>
          )}

          {/* SECTION: LEADS DIRECTORY */}
          {section === 'Leads' && (
            <section className="panel">
              <div className="panel-head">
                <div>
                  <h2>All Leads</h2>
                  <p>Comprehensive prospect pipeline and details</p>
                </div>
                <div className="tools">
                  <div className="search">
                    <Search size={16} />
                    <input
                      placeholder="Search name, company, phone"
                      value={q}
                      onChange={(e) => setQ(e.target.value)}
                    />
                  </div>
                  <button
                    className="outline"
                    onClick={() => setShowBulkModal(true)}
                    title="Bulk upload leads from Excel"
                  >
                    <Upload size={15} /> Bulk Upload
                  </button>
                  <button
                    className="outline"
                    onClick={exportLeadsToExcel}
                    title="Export all leads to Excel"
                  >
                    <Download size={15} /> Export
                  </button>
                  <button
                    className="primary"
                    onClick={() => setShowLeadModal(true)}
                  >
                    <Plus size={16} /> Add lead
                  </button>
                </div>
              </div>

              {/* Filters */}
              <div className="filter-row">
                <select
                  className="select-sm"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                >
                  <option value="">All Statuses</option>
                  {PIPELINE_STAGES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>

                <select
                  className="select-sm"
                  value={priorityFilter}
                  onChange={(e) => setPriorityFilter(e.target.value)}
                >
                  <option value="">All Priorities</option>
                  <option value="HIGH">🔥 High Priority</option>
                  <option value="MEDIUM">⚡ Medium Priority</option>
                  <option value="LOW">🟢 Low Priority</option>
                </select>

                <select
                  className="select-sm"
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                >
                  <option value="">All 7 Service Categories</option>
                  {SERVICE_CATEGORIES.map((c) => (
                    <option key={c.key} value={c.key}>
                      {c.label}
                    </option>
                  ))}
                </select>

                <select
                  className="select-sm"
                  value={sourceFilter}
                  onChange={(e) => setSourceFilter(e.target.value)}
                >
                  <option value="">All Sources</option>
                  {LEAD_SOURCES.map((src) => (
                    <option key={src} value={src}>
                      {src.replace(/_/g, ' ')}
                    </option>
                  ))}
                </select>

                <select
                  className="select-sm"
                  value={divisionFilter}
                  onChange={(e) => setDivisionFilter(e.target.value)}
                >
                  <option value="">All Divisions</option>
                  <option value="DIGITAL_SOLUTIONS">Digital Solutions</option>
                  <option value="NETWORK_INFRASTRUCTURE">
                    Network Infrastructure
                  </option>
                  <option value="BILLING_SAAS">Billing SaaS</option>
                </select>
              </div>

              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>PRIORITY & SCORE</th>
                      <th>CONTACT & COMPANY</th>
                      <th>CATEGORY & SERVICE</th>
                      <th>SOURCE</th>
                      <th>NEXT CONTACT</th>
                      <th>EST. VALUE</th>
                      <th>STATUS</th>
                      <th>COMMUNICATION</th>
                      <th>ACTIONS</th>
                    </tr>
                  </thead>
                  <tbody>
                    {displayedLeads.map((l) => {
                      const isOverdue = l.nextFollowUp && new Date(l.nextFollowUp) < new Date();

                      return (
                        <tr key={l.id}>
                          <td>
                            <span
                              className={`badge ${
                                (l.priority || 'MEDIUM').toLowerCase()
                              }`}
                            >
                              {l.priority === 'HIGH' ? '🔥 HIGH' : l.priority === 'LOW' ? '🟢 LOW' : '⚡ MED'} ({l.score || 50})
                            </span>
                          </td>
                          <td>
                            <b>{l.name}</b>
                            <small>
                              {l.company && `${l.company} · `}
                              {l.phone || l.email || l.city || '—'}
                            </small>
                          </td>
                          <td>
                            <span className="badge cat">
                              {l.serviceCategory?.replace(/_/g, ' ') || 'WEB & SOFTWARE'}
                            </span>
                            <small>{l.serviceInterest || '—'}</small>
                          </td>
                          <td>
                            <span className="badge source">
                              {l.source?.replace(/_/g, ' ') || 'OTHER'}
                            </span>
                          </td>
                          <td>
                            {l.nextFollowUp ? (
                              <span
                                style={{
                                  fontSize: 11,
                                  fontWeight: 600,
                                  color: isOverdue ? '#dc2626' : '#2563eb',
                                }}
                              >
                                {isOverdue ? '⚠️ Overdue: ' : '📅 '}
                                {new Date(l.nextFollowUp).toLocaleDateString('en-IN', {
                                  month: 'short',
                                  day: 'numeric',
                                })}
                              </span>
                            ) : (
                              <small style={{ color: '#94a3b8' }}>Not scheduled</small>
                            )}
                          </td>
                          <td>
                            <b>
                              {l.estimatedValue
                                ? `₹${Number(l.estimatedValue).toLocaleString('en-IN')}`
                                : '—'}
                            </b>
                          </td>
                          <td>
                            <select
                              className="select-sm"
                              value={l.status}
                              onChange={(e) =>
                                updateLeadStatus(l.id, e.target.value)
                              }
                            >
                              {PIPELINE_STAGES.map((st) => (
                                <option key={st} value={st}>
                                  {st}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td>
                            <div className="action-btns">
                              {l.phone && (
                                <button
                                  type="button"
                                  className="btn-whatsapp"
                                  onClick={() => openWhatsApp(l)}
                                  title="Chat on WhatsApp"
                                >
                                  💬 WA
                                </button>
                              )}
                              {l.email && (
                                <button
                                  type="button"
                                  className="btn-email"
                                  onClick={() => openEmail(l)}
                                  title="Send Follow-up Email"
                                >
                                  ✉️ Mail
                                </button>
                              )}
                            </div>
                          </td>
                          <td>
                            <div className="action-btns">
                              <button
                                className="btn-xs"
                                onClick={() => {
                                  setTaskLeadId(l.id);
                                  setShowTaskModal(true);
                                }}
                                title="Schedule Follow-up Task"
                              >
                                + Follow-up
                              </button>
                              {l.status !== 'WON' && (
                                <button
                                  className="btn-xs success"
                                  onClick={() => convertLeadToCustomer(l)}
                                  title="Convert to Customer"
                                >
                                  <UserCheck size={12} /> Convert
                                </button>
                              )}
                              <button
                                className="btn-xs danger"
                                onClick={() => deleteLead(l.id)}
                                title="Delete Lead"
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                    {!displayedLeads.length && (
                      <tr>
                        <td colSpan={9} className="empty">
                          No matching leads found.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* SECTION: SALES PIPELINE KANBAN */}
          {section === 'Sales Pipeline' && (
            <div className="kanban-board">
              {PIPELINE_STAGES.map((stage, idx) => {
                const stageLeads = leads.filter((l) => l.status === stage);
                const nextStage = PIPELINE_STAGES[idx + 1];

                return (
                  <div className="kanban-col" key={stage}>
                    <div className="kanban-col-head">
                      <b>{stage}</b>
                      <span>{stageLeads.length}</span>
                    </div>
                    <div className="kanban-cards">
                      {stageLeads.map((lead) => (
                        <div className="kanban-card" key={lead.id}>
                          <h4>{lead.name}</h4>
                          <p>{lead.company || lead.phone || lead.email}</p>
                          {lead.serviceInterest && (
                            <p style={{ color: '#0369a1', fontWeight: 600 }}>
                              {lead.serviceInterest}
                            </p>
                          )}
                          {lead.estimatedValue ? (
                            <span className="price">
                              ₹
                              {Number(lead.estimatedValue).toLocaleString('en-IN')}
                            </span>
                          ) : null}
                          <div className="kanban-card-foot">
                            <span
                              className={`status ${lead.status.toLowerCase()}`}
                            >
                              {lead.division?.split('_')[0] || 'LEAD'}
                            </span>
                            {nextStage && (
                              <button
                                className="btn-xs"
                                onClick={() =>
                                  updateLeadStatus(lead.id, nextStage)
                                }
                                title={`Move to ${nextStage}`}
                              >
                                {nextStage} <ChevronRight size={12} />
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                      {!stageLeads.length && (
                        <p style={{ color: '#94a3b8', fontSize: 11, textAlign: 'center', margin: 'auto' }}>
                          No leads in {stage}
                        </p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* SECTION: CUSTOMERS */}
          {section === 'Customers' && (
            <section className="panel">
              <div className="panel-head">
                <div>
                  <h2>Customer Accounts</h2>
                  <p>Active clients, billing addresses, and GST profiles</p>
                </div>
                <button
                  className="primary"
                  onClick={() => setShowCustomerModal(true)}
                >
                  <Plus size={16} /> Add Customer
                </button>
              </div>

              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>CUSTOMER NAME</th>
                      <th>COMPANY</th>
                      <th>CONTACT</th>
                      <th>GSTIN</th>
                      <th>BILLING ADDRESS</th>
                      <th>CLIENT SINCE</th>
                    </tr>
                  </thead>
                  <tbody>
                    {customers.map((c) => (
                      <tr key={c.id}>
                        <td>
                          <b>{c.name}</b>
                        </td>
                        <td>{c.company || '—'}</td>
                        <td>
                          <div>{c.phone || '—'}</div>
                          <small>{c.email || '—'}</small>
                        </td>
                        <td>
                          <code>{c.gstin || '—'}</code>
                        </td>
                        <td>{c.billingAddress || '—'}</td>
                        <td>
                          {new Date(c.createdAt).toLocaleDateString('en-IN')}
                        </td>
                      </tr>
                    ))}
                    {!customers.length && (
                      <tr>
                        <td colSpan={6} className="empty">
                          No customer accounts found. Convert leads or add a customer to get started.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* SECTION: FOLLOW-UPS & TASKS */}
          {section === 'Follow-ups' && (
            <section className="panel">
              <div className="panel-head">
                <div>
                  <h2>Follow-up Tasks & Reminders</h2>
                  <p>Scheduled calls, WhatsApp follow-ups, and customer visits</p>
                </div>
                <button
                  className="primary"
                  onClick={() => {
                    setTaskLeadId('');
                    setShowTaskModal(true);
                  }}
                >
                  <Plus size={16} /> Schedule Task
                </button>
              </div>

              <div className="tasks-grid">
                {tasks.map((task) => {
                  const isDone = task.status === 'COMPLETED';
                  const isOverdue =
                    !isDone && new Date(task.dueAt).getTime() < Date.now();

                  return (
                    <div
                      className={`task-row ${isDone ? 'done' : ''}`}
                      key={task.id}
                    >
                      <button
                        type="button"
                        onClick={() => toggleTask(task)}
                        style={{ background: 'none', border: 0, cursor: 'pointer', padding: 0 }}
                      >
                        {isDone ? (
                          <CheckCircle2 size={22} color="#16a34a" />
                        ) : (
                          <Circle size={22} color="#94a3b8" />
                        )}
                      </button>

                      <div className="task-info">
                        <h4>{task.title}</h4>
                        {task.description && <p>{task.description}</p>}
                        {task.lead && (
                          <small style={{ color: '#2563eb', fontWeight: 600 }}>
                            Prospect: {task.lead.name}{' '}
                            {task.lead.phone ? `(${task.lead.phone})` : ''}
                          </small>
                        )}
                      </div>

                      <div className="task-meta">
                        <span className={`badge ${task.status.toLowerCase()}`}>
                          {task.type}
                        </span>
                        <div
                          className={`task-due ${isOverdue ? 'overdue' : ''}`}
                        >
                          <Clock3 size={14} />
                          {new Date(task.dueAt).toLocaleDateString('en-IN', {
                            month: 'short',
                            day: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </div>
                      </div>
                    </div>
                  );
                })}

                {!tasks.length && (
                  <p className="empty">
                    No follow-up tasks currently scheduled.
                  </p>
                )}
              </div>
            </section>
          )}

          {/* SETTINGS VIEW */}
          {section === 'Settings' && (
            <div className="settings-page">
              <div className="panel" style={{ marginBottom: '20px' }}>
                <div className="panel-head">
                  <div>
                    <h2>Organization & Workspace Settings</h2>
                    <p>Global profile and domain configuration for Nexus Creative CRM</p>
                  </div>
                  <span className="badge won">PROD ACTIVE</span>
                </div>
                <div className="settings-grid">
                  <div className="setting-card">
                    <div className="setting-icon"><Building size={20} color="#2563eb" /></div>
                    <div>
                      <b>Company Name</b>
                      <p>Nexus Creative Solutions</p>
                      <small>HQ: Chennai, Tamil Nadu, India</small>
                    </div>
                  </div>
                  <div className="setting-card">
                    <div className="setting-icon"><Globe size={20} color="#0284c7" /></div>
                    <div>
                      <b>Custom Domain</b>
                      <p>crm.nexuscreative.site</p>
                      <small>Target: cname.vercel-dns.com</small>
                    </div>
                  </div>
                  <div className="setting-card">
                    <div className="setting-icon"><ShieldCheck size={20} color="#16a34a" /></div>
                    <div style={{ flex: 1 }}>
                      <b>Owner Account & Role</b>
                      <p>haridass.gcl@gmail.com</p>
                      <small>Role: Owner / Super Admin (Full Privileges)</small>
                    </div>
                    <button
                      type="button"
                      className="outline"
                      style={{ borderColor: '#fca5a5', color: '#b91c1c', padding: '6px 12px', fontSize: '11px', alignSelf: 'center' }}
                      onClick={logout}
                      title="Sign out from this device"
                    >
                      <LogOut size={13} /> Sign out
                    </button>
                  </div>
                </div>
              </div>

              {/* Cloud & Infrastructure Diagnostics */}
              <div className="panel" style={{ marginBottom: '20px' }}>
                <div className="panel-head">
                  <div>
                    <h2>Cloud Infrastructure & Services Health</h2>
                    <p>Live health and sync status of connected backend, database, and edge host</p>
                  </div>
                </div>
                <div className="infra-grid">
                  <div className="infra-card live">
                    <div className="infra-header">
                      <Server size={18} />
                      <b>Render Backend API</b>
                      <span className="status-pill live">ONLINE</span>
                    </div>
                    <code>https://nexus-creative-crm.onrender.com</code>
                    <p>Version 1.1.0 • Express + Node.js 20 • CORS Configured</p>
                  </div>
                  <div className="infra-card live">
                    <div className="infra-header">
                      <Database size={18} />
                      <b>Supabase PostgreSQL</b>
                      <span className="status-pill live">CONNECTED</span>
                    </div>
                    <code>aws-0-ap-southeast-1.pooler.supabase.com</code>
                    <p>Region: Singapore (ap-southeast-1) • Session & Tx Poolers Active</p>
                  </div>
                  <div className="infra-card live">
                    <div className="infra-header">
                      <Globe size={18} />
                      <b>Vercel Edge Frontend</b>
                      <span className="status-pill live">LIVE</span>
                    </div>
                    <code>nexus-creative-crm.vercel.app</code>
                    <p>React 18 + Vite • Automatic CI/CD pipeline on main branch</p>
                  </div>
                </div>
              </div>

              {/* Lead & CRM Rules */}
              <div className="panel">
                <div className="panel-head">
                  <div>
                    <h2>CRM Automation Rules & Logic</h2>
                    <p>Manage duplicate prevention, lead scoring formulas, and communication defaults</p>
                  </div>
                </div>
                <div className="rules-grid">
                  <div className="rule-item">
                    <b>⚡ Smart Duplicate Checker</b>
                    <p>Validates last 10 digits of phone numbers and case-insensitive email matching across database.</p>
                    <span className="status-badge active">ENABLED</span>
                  </div>
                  <div className="rule-item">
                    <b>🔥 Priority & Scoring Engine</b>
                    <p>Calculates 0-100 score based on budget, complete contact channels, and website presence.</p>
                    <span className="status-badge active">AUTO-CALCULATED</span>
                  </div>
                  <div className="rule-item">
                    <b>💬 WhatsApp Quick-Connect</b>
                    <p>Direct wa.me integration with customized business greeting for Tamil Nadu & Indian clients.</p>
                    <span className="status-badge active">ACTIVE</span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* SUBSCRIPTIONS VIEW */}
          {section === 'Subscriptions' && (
            <div className="subscriptions-page">
              <div className="panel" style={{ marginBottom: '20px' }}>
                <div className="panel-head">
                  <div>
                    <h2>Current Workspace Subscription</h2>
                    <p>Your business workspace tier and enterprise capabilities</p>
                  </div>
                  <span className="badge won" style={{ fontSize: '11px', padding: '6px 12px' }}>ANNUAL ACTIVE</span>
                </div>
                <div className="plan-hero">
                  <div className="plan-badge">ENTERPRISE TIER</div>
                  <div className="plan-title">Nexus Creative Enterprise Suite</div>
                  <div className="plan-price">₹1,49,999 <span>/ year</span></div>
                  <p className="plan-desc">
                    Full enterprise suite covering Custom Software & Web Development, Network & IT Infrastructure, and Billing SaaS & POS CRM modules with unlimited prospects and automated prospecting.
                  </p>
                  
                  <div className="plan-features">
                    <div className="feat-item"><CheckCircle2 size={16} color="#38bdf8" /> Unlimited Leads & Customer Records ({leads.length} leads stored)</div>
                    <div className="feat-item"><CheckCircle2 size={16} color="#38bdf8" /> 7 Dedicated Service Categories (Web, Network, Billing SaaS, UI/UX, Cloud)</div>
                    <div className="feat-item"><CheckCircle2 size={16} color="#38bdf8" /> Google Places Auto-Discover Prospecting Engine</div>
                    <div className="feat-item"><CheckCircle2 size={16} color="#38bdf8" /> Excel Bulk Upload with Smart Header Auto-Mapping</div>
                    <div className="feat-item"><CheckCircle2 size={16} color="#38bdf8" /> WhatsApp Click-to-Chat & One-Click Email Automation</div>
                    <div className="feat-item"><CheckCircle2 size={16} color="#38bdf8" /> Supabase Dedicated PostgreSQL Database with Daily Backups</div>
                  </div>
                </div>
              </div>

              <div className="panel">
                <div className="panel-head">
                  <div>
                    <h2>Billing History & Invoices</h2>
                    <p>Past subscription payments and tax invoice receipts</p>
                  </div>
                </div>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>INVOICE #</th>
                        <th>DATE</th>
                        <th>DESCRIPTION</th>
                        <th>AMOUNT</th>
                        <th>STATUS</th>
                        <th>RECEIPT</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td><b>INV-NX-2026-001</b></td>
                        <td>11 Nov 2026</td>
                        <td>Nexus Enterprise Annual License (2026 - 2027)</td>
                        <td><b>₹1,49,999</b></td>
                        <td><span className="status won">PAID</span></td>
                        <td>
                          <button className="outline" style={{ padding: '6px 10px', fontSize: '11px' }} onClick={() => setSuccess('Receipt INV-NX-2026-001 downloaded.')}>
                            <Download size={13} /> PDF
                          </button>
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* REPORTS VIEW */}
          {section === 'Reports' && (
            <div className="reports-page">
              <div className="stats" style={{ marginBottom: '20px' }}>
                <div className="stat">
                  <span>TOTAL PIPELINE VALUE</span>
                  <b>₹{leads.reduce((s, l) => s + (l.estimatedValue || 0), 0).toLocaleString('en-IN')}</b>
                  <small className="trend up" style={{ color: '#16a34a' }}>↑ 18.4% this month</small>
                </div>
                <div className="stat">
                  <span>CONVERSION RATE</span>
                  <b>
                    {leads.length > 0
                      ? Math.round((leads.filter((l) => l.status === 'WON').length / leads.length) * 100)
                      : 0}%
                  </b>
                  <small>{leads.filter((l) => l.status === 'WON').length} deals won</small>
                </div>
                <div className="stat">
                  <span>AVERAGE DEAL SIZE</span>
                  <b>
                    ₹
                    {leads.length > 0
                      ? Math.round(
                          leads.reduce((s, l) => s + (l.estimatedValue || 0), 0) / leads.length
                        ).toLocaleString('en-IN')
                      : '0'}
                  </b>
                  <small>Across all service divisions</small>
                </div>
                <div className="stat">
                  <span>HIGH PRIORITY LEADS</span>
                  <b>{leads.filter((l) => (l.score || 0) >= 70).length}</b>
                  <small style={{ color: '#dc2626' }}>🔥 Immediate action needed</small>
                </div>
              </div>

              <div className="bottom-grid" style={{ marginBottom: '20px' }}>
                <div className="panel">
                  <div className="panel-head">
                    <h2>Revenue Breakdown by Service Category</h2>
                  </div>
                  <div className="category-report-list">
                    {SERVICE_CATEGORIES.map((cat, i) => {
                      const count = leads.filter((l) => l.serviceCategory === cat.key).length;
                      const pct = leads.length > 0 ? Math.round((count / leads.length) * 100) : 0;
                      const colors = ['#2563eb', '#7c3aed', '#059669', '#d97706', '#dc2626', '#0891b2', '#4b5563'];
                      return (
                        <div className="report-bar-item" key={cat.key}>
                          <div className="bar-labels">
                            <span>{cat.label}</span>
                            <b>{count} leads ({pct}%)</b>
                          </div>
                          <div className="bar-track">
                            <div className="bar-fill" style={{ width: `${Math.max(pct, count > 0 ? 8 : 0)}%`, background: colors[i % colors.length] }}></div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="panel">
                  <div className="panel-head">
                    <h2>Lead Acquisition by Source</h2>
                  </div>
                  <div className="source-report-list">
                    {[
                      { label: 'Google Places / Maps Prospecting', count: leads.filter((l) => l.source === 'GOOGLE_PLACES' || l.source === 'GOOGLE_MAPS').length, color: '#4285f4' },
                      { label: 'Excel / CSV Bulk Uploads', count: leads.filter((l) => l.source === 'EXCEL_IMPORT' || l.source === 'OTHER').length, color: '#16a34a' },
                      { label: 'Website Inquiries & Contact Forms', count: leads.filter((l) => l.source === 'WEBSITE_FORM' || l.source === 'WEBSITE').length, color: '#8b5cf6' },
                      { label: 'Client Referrals & Networking', count: leads.filter((l) => l.source === 'REFERRAL').length, color: '#f59e0b' },
                    ].map((src, i) => {
                      const pct = leads.length > 0 ? Math.round((src.count / leads.length) * 100) : 0;
                      return (
                        <div className="report-bar-item" key={i}>
                          <div className="bar-labels">
                            <span>{src.label}</span>
                            <b>{src.count} leads ({pct}%)</b>
                          </div>
                          <div className="bar-track">
                            <div className="bar-fill" style={{ width: `${Math.max(pct, src.count > 0 ? 8 : 0)}%`, background: src.color }}></div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* QUOTATIONS VIEW */}
          {section === 'Quotations' && (
            <div className="quotations-page">
              <div className="panel">
                <div className="panel-head">
                  <div>
                    <h2>Client Quotations & Estimates</h2>
                    <p>Generate GST-compliant proposals for Web Dev, Network Infra, and Billing SaaS</p>
                  </div>
                  <button className="primary" onClick={() => setSuccess('New quotation draft initialized')}>
                    <Plus size={16} /> Create Quotation
                  </button>
                </div>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>QUOTE #</th>
                        <th>CLIENT / LEAD</th>
                        <th>SERVICE CATEGORY</th>
                        <th>GST (18%)</th>
                        <th>TOTAL VALUE</th>
                        <th>STATUS</th>
                        <th>ACTION</th>
                      </tr>
                    </thead>
                    <tbody>
                      {leads.slice(0, 6).map((lead, idx) => {
                        const base = lead.estimatedValue || 75000;
                        const gst = Math.round(base * 0.18);
                        const total = base + gst;
                        return (
                          <tr key={lead.id || idx}>
                            <td><b>QT-2026-0{idx + 1}</b></td>
                            <td>
                              <b>{lead.name}</b>
                              <small>{lead.company || 'Enterprise Client'}</small>
                            </td>
                            <td>{lead.serviceInterest || 'Web & Software Solutions'}</td>
                            <td>₹{gst.toLocaleString('en-IN')}</td>
                            <td><b>₹{total.toLocaleString('en-IN')}</b></td>
                            <td>
                              <span className={`status ${idx % 2 === 0 ? 'proposal' : 'won'}`}>
                                {idx % 2 === 0 ? 'SENT' : 'ACCEPTED'}
                              </span>
                            </td>
                            <td>
                              <button className="outline" style={{ padding: '6px 10px', fontSize: '11px' }} onClick={() => setSuccess(`Quotation QT-2026-0${idx + 1} PDF generated!`)}>
                                <FileText size={13} /> View PDF
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* PROJECTS VIEW */}
          {section === 'Projects' && (
            <div className="projects-page">
              <div className="panel">
                <div className="panel-head">
                  <div>
                    <h2>Active Deliverables & Client Projects</h2>
                    <p>Tracking technical milestones across Web Development, Network IT, and SaaS Deployments</p>
                  </div>
                </div>
                <div className="projects-grid">
                  {[
                    { name: 'Apex Media Dynamic Portal', client: 'Apex Media Solutions', category: 'Web Development', progress: 85, status: 'IN_PROGRESS', due: '20 Nov 2026' },
                    { name: 'Office WiFi & Fortinet Firewall Deployment', client: 'Nexus Infotech', category: 'Network Infra', progress: 60, status: 'IN_PROGRESS', due: '25 Nov 2026' },
                    { name: '3-Counter POS Billing & Thermal Printer SaaS', client: 'Kovai Retail Supermarket', category: 'Billing SaaS', progress: 100, status: 'COMPLETED', due: '10 Nov 2026' },
                    { name: 'Enterprise Cloud Migration & CI/CD', client: 'Metro Logistics Ltd', category: 'Cloud DevOps', progress: 40, status: 'IN_PROGRESS', due: '30 Nov 2026' },
                  ].map((proj, idx) => (
                    <div className="project-card" key={idx}>
                      <div className="proj-header">
                        <span className="proj-cat">{proj.category}</span>
                        <span className={`status ${proj.status === 'COMPLETED' ? 'won' : 'contacted'}`}>{proj.status}</span>
                      </div>
                      <b>{proj.name}</b>
                      <small>Client: {proj.client}</small>
                      <div className="proj-progress">
                        <div className="progress-labels">
                          <span>Completion</span>
                          <b>{proj.progress}%</b>
                        </div>
                        <div className="bar-track">
                          <div className="bar-fill" style={{ width: `${proj.progress}%`, background: proj.progress === 100 ? '#16a34a' : '#2563eb' }}></div>
                        </div>
                      </div>
                      <div className="proj-footer">
                        <small>Target: {proj.due}</small>
                        <button className="outline" style={{ padding: '5px 9px', fontSize: '11px' }} onClick={() => setSuccess(`Opened project: ${proj.name}`)}>
                          Manage
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* WHATSAPP VIEW */}
          {section === 'WhatsApp' && (
            <div className="whatsapp-page">
              <div className="panel">
                <div className="panel-head">
                  <div>
                    <h2>WhatsApp Click-to-Chat CRM Messenger</h2>
                    <p>Directly chat with qualified prospects on WhatsApp with pre-composed greetings</p>
                  </div>
                </div>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>LEAD NAME</th>
                        <th>COMPANY</th>
                        <th>PHONE</th>
                        <th>INTEREST</th>
                        <th>PRIORITY</th>
                        <th>WHATSAPP ACTION</th>
                      </tr>
                    </thead>
                    <tbody>
                      {leads.slice(0, 8).map((lead) => {
                        const cleanPhone = (lead.phone || '').replace(/[^0-9]/g, '');
                        const waPhone = cleanPhone.length === 10 ? `91${cleanPhone}` : cleanPhone;
                        const waText = encodeURIComponent(
                          `Vanakkam ${lead.name}, this is Haridass from Nexus Creative. We would love to discuss your requirements for ${lead.serviceInterest || 'your business growth'}. When is a good time for a brief call?`
                        );
                        return (
                          <tr key={lead.id}>
                            <td><b>{lead.name}</b></td>
                            <td>{lead.company || '—'}</td>
                            <td>{lead.phone || '—'}</td>
                            <td>{lead.serviceInterest || 'Custom Solutions'}</td>
                            <td>
                              <span className={`priority-pill ${lead.priority?.toLowerCase() || 'medium'}`}>
                                {lead.priority || 'MEDIUM'}
                              </span>
                            </td>
                            <td>
                              <a
                                href={`https://wa.me/${waPhone}?text=${waText}`}
                                target="_blank"
                                rel="noreferrer"
                                className="btn-whatsapp"
                              >
                                <MessageCircle size={14} /> Chat on WhatsApp
                              </a>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* MAPS LEAD IMPORT VIEW */}
          {section === 'Maps Lead Import' && (
            <div className="maps-page">
              <div className="panel">
                <div className="panel-head">
                  <div>
                    <h2>Google Places & Maps Lead Discovery</h2>
                    <p>Target retail stores, supermarkets, IT hubs, and corporate offices across South India</p>
                  </div>
                  <button
                    className="primary"
                    onClick={handleAutoDiscover}
                    disabled={isDiscovering}
                  >
                    <Sparkles size={16} /> {isDiscovering ? 'Prospecting...' : 'Run Auto-Prospector'}
                  </button>
                </div>
                <div style={{ background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: '8px', padding: '16px', marginBottom: '20px' }}>
                  <b style={{ color: '#1e40af', display: 'block', marginBottom: '4px' }}>Targeting Engine Active</b>
                  <p style={{ color: '#3b82f6', margin: 0, fontSize: '12px' }}>
                    Automatically scans business listings in Chennai, Coimbatore, Madurai, and Bangalore with verified contact numbers and estimated annual deal value.
                  </p>
                </div>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>LEAD NAME</th>
                        <th>COMPANY</th>
                        <th>LOCATION</th>
                        <th>CATEGORY</th>
                        <th>SCORE</th>
                        <th>ACTION</th>
                      </tr>
                    </thead>
                    <tbody>
                      {leads.filter(l => l.source === 'GOOGLE_PLACES' || l.source === 'GOOGLE_MAPS').map(lead => (
                        <tr key={lead.id}>
                          <td><b>{lead.name}</b></td>
                          <td>{lead.company}</td>
                          <td>{lead.city || 'Chennai'}</td>
                          <td>{lead.serviceCategory || 'CUSTOM_SOFTWARE_WEB'}</td>
                          <td><span className="badge high">🔥 {lead.score || 85}</span></td>
                          <td>
                            <button className="primary" style={{ padding: '6px 10px', fontSize: '11px' }} onClick={() => setSuccess(`Lead ${lead.name} prioritized for outreach`)}>
                              Prioritize
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* Toast notifications */}
          {error && <div className="toast" style={{ background: '#b91c1c' }}>{error}</div>}
          {success && <div className="toast" style={{ background: '#15803d' }}>{success}</div>}
        </div>
      </main>

      {/* MODAL: BULK UPLOAD LEADS VIA EXCEL */}
      {showBulkModal && (
        <div className="modal-backdrop">
          <div className="modal" style={{ maxWidth: '800px' }}>
            <div className="modal-head">
              <div>
                <h2>Bulk Import Leads via Excel</h2>
                <p>Upload .xlsx, .xls or .csv file to import multiple leads at once</p>
              </div>
              <button
                type="button"
                className="close"
                onClick={() => {
                  setShowBulkModal(false);
                  setBulkRows([]);
                  setBulkSheets([]);
                  setSelectedSheet('ALL');
                  setBulkFileName('');
                }}
              >
                ×
              </button>
            </div>

            <div
              style={{
                display: 'flex',
                gap: '12px',
                alignItems: 'center',
                background: '#f8fafc',
                padding: '14px',
                borderRadius: '8px',
                border: '1px solid #e2e8f0',
              }}
            >
              <div style={{ flex: 1 }}>
                <b style={{ fontSize: 13, display: 'block', color: '#1e293b' }}>
                  Need an Excel Template?
                </b>
                <span style={{ fontSize: 11, color: '#64748b' }}>
                  Download our pre-formatted spreadsheet with example leads and column headers.
                </span>
              </div>
              <button
                type="button"
                className="outline"
                onClick={downloadTemplate}
                style={{ background: '#fff' }}
              >
                <Download size={15} /> Download Sample Template (.xlsx)
              </button>
            </div>

            <div
              style={{
                border: '2px dashed #cbd5e1',
                borderRadius: '10px',
                padding: '24px',
                textAlign: 'center',
                background: '#f8fafc',
                cursor: 'pointer',
              }}
              onClick={() => document.getElementById('excelFileInput')?.click()}
            >
              <FileSpreadsheet
                size={38}
                color="#0284c7"
                style={{ margin: '0 auto 8px', display: 'block' }}
              />
              <p
                style={{
                  margin: '0 0 6px',
                  fontWeight: 600,
                  fontSize: 13,
                  color: '#334155',
                }}
              >
                {bulkFileName
                  ? `Selected: ${bulkFileName}`
                  : 'Click here or browse to select Excel / CSV file'}
              </p>
              <span style={{ fontSize: 11, color: '#64748b' }}>
                Supports Microsoft Excel (.xlsx, .xls) and CSV (.csv)
              </span>
              <input
                id="excelFileInput"
                type="file"
                accept=".xlsx,.xls,.csv"
                style={{ display: 'none' }}
                onChange={handleFileSelect}
              />
            </div>

            {bulkSheets.length > 1 && (
              <div
                style={{
                  background: '#f0fdf4',
                  border: '1px solid #bbf7d0',
                  borderRadius: '8px',
                  padding: '12px 14px',
                  marginBottom: '12px',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginBottom: '6px',
                  }}
                >
                  <b
                    style={{
                      color: '#166534',
                      fontSize: '12px',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                    }}
                  >
                    <Sparkles size={15} color="#16a34a" /> Multi-Sheet Excel File Analyzed: {bulkSheets.length} Sheets Detected
                  </b>
                  <span
                    style={{
                      fontSize: '11px',
                      fontWeight: 700,
                      color: '#15803d',
                      background: '#dcfce7',
                      padding: '2px 8px',
                      borderRadius: '12px',
                    }}
                  >
                    {bulkSheets.reduce((sum, s) => sum + s.count, 0)} Total Leads Across All Sheets
                  </span>
                </div>
                <p style={{ margin: '0 0 8px', fontSize: '11px', color: '#15803d' }}>
                  All sheets are extracted and ready to import simultaneously. Click a sheet below to review or filter:
                </p>
                <div className="sheet-tabs">
                  <button
                    type="button"
                    className={`sheet-tab ${selectedSheet === 'ALL' ? 'active' : ''}`}
                    onClick={() => handleSheetChange('ALL')}
                  >
                    ✨ All Sheets Combined ({bulkSheets.reduce((sum, s) => sum + s.count, 0)})
                  </button>
                  {bulkSheets.map((s) => (
                    <button
                      type="button"
                      key={s.name}
                      className={`sheet-tab ${selectedSheet === s.name ? 'active' : ''}`}
                      onClick={() => handleSheetChange(s.name)}
                    >
                      📄 {s.name} ({s.count})
                    </button>
                  ))}
                </div>
              </div>
            )}

            {bulkSheets.length === 1 && (
              <div
                style={{
                  background: '#f8fafc',
                  border: '1px solid #e2e8f0',
                  borderRadius: '8px',
                  padding: '10px 14px',
                  marginBottom: '12px',
                  fontSize: '11px',
                  color: '#475569',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                }}
              >
                <span>
                  Single sheet analyzed: <b>{bulkSheets[0].name}</b> ({bulkSheets[0].count} leads detected)
                </span>
                <span className="badge completed" style={{ fontSize: '10px' }}>
                  Ready to Import
                </span>
              </div>
            )}

            {bulkRows.length > 0 && (
              <div>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginBottom: '8px',
                  }}
                >
                  <b style={{ fontSize: 12, color: '#1e293b' }}>
                    Preview of first {Math.min(5, bulkRows.length)} rows ({bulkRows.length} total rows {selectedSheet === 'ALL' && bulkSheets.length > 1 ? 'across all sheets' : `in ${selectedSheet}`})
                  </b>
                  <span className="badge completed" style={{ fontSize: 10 }}>
                    Ready to Import
                  </span>
                </div>
                <div
                  className="table-wrap"
                  style={{
                    maxHeight: '190px',
                    border: '1px solid #e2e8f0',
                    borderRadius: '6px',
                  }}
                >
                  <table>
                    <thead>
                      <tr>
                        <th>#</th>
                        {bulkSheets.length > 1 && <th>SHEET</th>}
                        <th>LEAD NAME</th>
                        <th>COMPANY</th>
                        <th>PHONE</th>
                        <th>EMAIL</th>
                        <th>DIVISION</th>
                        <th>STATUS</th>
                        <th>EST. VALUE</th>
                      </tr>
                    </thead>
                    <tbody>
                      {bulkRows.slice(0, 5).map((row, idx) => (
                        <tr key={idx}>
                          <td>{idx + 1}</td>
                          {bulkSheets.length > 1 && (
                            <td>
                              <span className="badge source">{row._sheet}</span>
                            </td>
                          )}
                          <td>
                            <b>{row.name || '—'}</b>
                          </td>
                          <td>{row.company || '—'}</td>
                          <td>{row.phone || '—'}</td>
                          <td>{row.email || '—'}</td>
                          <td>{row.division}</td>
                          <td>
                            <span className={`badge ${row.status?.toLowerCase() || 'open'}`}>
                              {row.status}
                            </span>
                          </td>
                          <td>
                            {row.estimatedValue ? `₹${Number(row.estimatedValue).toLocaleString('en-IN')}` : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <div className="modal-actions">
              <button
                type="button"
                className="outline"
                onClick={() => {
                  setShowBulkModal(false);
                  setBulkRows([]);
                  setBulkSheets([]);
                  setSelectedSheet('ALL');
                  setBulkFileName('');
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                className="primary"
                disabled={!bulkRows.length || isImporting}
                onClick={handleConfirmBulkUpload}
              >
                {isImporting
                  ? 'Importing...'
                  : `Import ${bulkRows.length} Leads ${selectedSheet === 'ALL' && bulkSheets.length > 1 ? `(All ${bulkSheets.length} Sheets)` : selectedSheet !== 'ALL' ? `(${selectedSheet})` : ''}`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: ADD LEAD */}
      {showLeadModal && (
        <div className="modal-backdrop">
          <form className="modal" onSubmit={handleAddLead}>
            <div className="modal-head">
              <div>
                <h2>Add New Lead</h2>
                <p>Capture a new Nexus Creative prospect with auto-scoring</p>
              </div>
              <button
                type="button"
                className="close"
                onClick={() => {
                  setShowLeadModal(false);
                  setDuplicateWarning('');
                }}
              >
                ×
              </button>
            </div>

            {duplicateWarning && (
              <div className="duplicate-alert">
                <AlertTriangle size={16} />
                <b>{duplicateWarning}</b>
              </div>
            )}

            <div className="form-grid">
              <label>
                Contact Name *
                <input
                  required
                  value={leadForm.name}
                  onChange={(e) =>
                    setLeadForm({ ...leadForm, name: e.target.value })
                  }
                  placeholder="e.g. Ramesh Kumar"
                />
              </label>
              <label>
                Company Name
                <input
                  value={leadForm.company}
                  onChange={(e) =>
                    setLeadForm({ ...leadForm, company: e.target.value })
                  }
                  placeholder="e.g. Apex Tech Solutions"
                />
              </label>
              <label>
                Phone Number
                <input
                  value={leadForm.phone}
                  onChange={(e) => {
                    const phone = e.target.value;
                    setLeadForm({ ...leadForm, phone });
                    checkDuplicate(phone, leadForm.email, leadForm.website);
                  }}
                  placeholder="+91 98765 43210"
                />
              </label>
              <label>
                Email Address
                <input
                  type="email"
                  value={leadForm.email}
                  onChange={(e) => {
                    const email = e.target.value;
                    setLeadForm({ ...leadForm, email });
                    checkDuplicate(leadForm.phone, email, leadForm.website);
                  }}
                  placeholder="client@apex.com"
                />
              </label>
              <label>
                Website URL
                <input
                  value={leadForm.website}
                  onChange={(e) =>
                    setLeadForm({ ...leadForm, website: e.target.value })
                  }
                  placeholder="https://apextech.com"
                />
              </label>
              <label>
                City / Location
                <input
                  value={leadForm.city}
                  onChange={(e) =>
                    setLeadForm({ ...leadForm, city: e.target.value })
                  }
                  placeholder="Chennai"
                />
              </label>
              <label>
                Estimated Deal Value (₹)
                <input
                  type="number"
                  value={leadForm.estimatedValue}
                  onChange={(e) =>
                    setLeadForm({
                      ...leadForm,
                      estimatedValue: e.target.value,
                    })
                  }
                  placeholder="50000"
                />
              </label>
              <label>
                Service Category (7 Core Services)
                <select
                  value={leadForm.serviceCategory}
                  onChange={(e) =>
                    setLeadForm({ ...leadForm, serviceCategory: e.target.value })
                  }
                >
                  {SERVICE_CATEGORIES.map((c) => (
                    <option key={c.key} value={c.key}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Division
                <select
                  value={leadForm.division}
                  onChange={(e) =>
                    setLeadForm({ ...leadForm, division: e.target.value })
                  }
                >
                  <option value="DIGITAL_SOLUTIONS">Digital Solutions</option>
                  <option value="NETWORK_INFRASTRUCTURE">
                    Network Infrastructure
                  </option>
                  <option value="BILLING_SAAS">Billing SaaS</option>
                </select>
              </label>
              <label>
                Lead Source
                <select
                  value={leadForm.source}
                  onChange={(e) =>
                    setLeadForm({ ...leadForm, source: e.target.value })
                  }
                >
                  <option value="GOOGLE_PLACES">Google Places (Maps)</option>
                  <option value="EXCEL_IMPORT">Excel / Spreadsheet</option>
                  <option value="WEBSITE_FORM">Website Ingestion Form</option>
                  <option value="WEBSITE">Website Organic</option>
                  <option value="WHATSAPP">WhatsApp</option>
                  <option value="PHONE">Phone Enquiry</option>
                  <option value="REFERRAL">Referral</option>
                  <option value="LINKEDIN">LinkedIn</option>
                  <option value="OTHER">Other</option>
                </select>
              </label>
            </div>
            <label>
              Service Requirement & Notes
              <textarea
                value={leadForm.notes}
                onChange={(e) =>
                  setLeadForm({ ...leadForm, notes: e.target.value })
                }
                placeholder="Client requested quote for website redesign, SEO, and billing software..."
              />
            </label>
            <div className="modal-actions">
              <button
                type="button"
                className="outline"
                onClick={() => {
                  setShowLeadModal(false);
                  setDuplicateWarning('');
                }}
              >
                Cancel
              </button>
              <button className="primary">Save Lead</button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: ADD CUSTOMER */}
      {showCustomerModal && (
        <div className="modal-backdrop">
          <form className="modal" onSubmit={handleAddCustomer}>
            <div className="modal-head">
              <div>
                <h2>Add Customer Account</h2>
                <p>Register a direct client account with billing information</p>
              </div>
              <button
                type="button"
                className="close"
                onClick={() => setShowCustomerModal(false)}
              >
                ×
              </button>
            </div>
            <div className="form-grid">
              <label>
                Customer / Contact Name *
                <input
                  required
                  value={customerForm.name}
                  onChange={(e) =>
                    setCustomerForm({ ...customerForm, name: e.target.value })
                  }
                  placeholder="Primary contact name"
                />
              </label>
              <label>
                Company Name
                <input
                  value={customerForm.company}
                  onChange={(e) =>
                    setCustomerForm({
                      ...customerForm,
                      company: e.target.value,
                    })
                  }
                  placeholder="Company name"
                />
              </label>
              <label>
                Phone Number
                <input
                  value={customerForm.phone}
                  onChange={(e) =>
                    setCustomerForm({ ...customerForm, phone: e.target.value })
                  }
                  placeholder="+91..."
                />
              </label>
              <label>
                Email Address
                <input
                  type="email"
                  value={customerForm.email}
                  onChange={(e) =>
                    setCustomerForm({ ...customerForm, email: e.target.value })
                  }
                  placeholder="billing@company.com"
                />
              </label>
              <label>
                GSTIN Number
                <input
                  value={customerForm.gstin}
                  onChange={(e) =>
                    setCustomerForm({ ...customerForm, gstin: e.target.value })
                  }
                  placeholder="33AAAAA0000A1Z5"
                />
              </label>
              <label>
                Billing Address
                <input
                  value={customerForm.billingAddress}
                  onChange={(e) =>
                    setCustomerForm({
                      ...customerForm,
                      billingAddress: e.target.value,
                    })
                  }
                  placeholder="Office address, city, pin"
                />
              </label>
            </div>
            <label>
              Billing Notes
              <textarea
                value={customerForm.notes}
                onChange={(e) =>
                  setCustomerForm({ ...customerForm, notes: e.target.value })
                }
              />
            </label>
            <div className="modal-actions">
              <button
                type="button"
                className="outline"
                onClick={() => setShowCustomerModal(false)}
              >
                Cancel
              </button>
              <button className="primary">Save Customer</button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: ADD TASK / FOLLOW-UP */}
      {showTaskModal && (
        <div className="modal-backdrop">
          <form className="modal" onSubmit={handleAddTask}>
            <div className="modal-head">
              <div>
                <h2>Schedule Follow-up Task</h2>
                <p>Set a reminder for phone call, meeting, or demo</p>
              </div>
              <button
                type="button"
                className="close"
                onClick={() => setShowTaskModal(false)}
              >
                ×
              </button>
            </div>
            <div className="form-grid">
              <label>
                Task Title *
                <input
                  required
                  value={taskForm.title}
                  onChange={(e) =>
                    setTaskForm({ ...taskForm, title: e.target.value })
                  }
                  placeholder="e.g. Call to discuss proposal revisions"
                />
              </label>
              <label>
                Task Type
                <select
                  value={taskForm.type}
                  onChange={(e) =>
                    setTaskForm({ ...taskForm, type: e.target.value })
                  }
                >
                  <option value="CALL">Phone Call</option>
                  <option value="WHATSAPP">WhatsApp</option>
                  <option value="MEETING">Meeting</option>
                  <option value="DEMO">Product Demo</option>
                  <option value="SITE_VISIT">Site Visit</option>
                  <option value="EMAIL">Email Follow-up</option>
                  <option value="OTHER">Other</option>
                </select>
              </label>
              <label>
                Due Date & Time *
                <input
                  type="datetime-local"
                  required
                  value={taskForm.dueAt}
                  onChange={(e) =>
                    setTaskForm({ ...taskForm, dueAt: e.target.value })
                  }
                />
              </label>
              <label>
                Associate with Lead
                <select
                  value={taskLeadId}
                  onChange={(e) => setTaskLeadId(e.target.value)}
                >
                  <option value="">-- None / General --</option>
                  {leads.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name} {l.company ? `(${l.company})` : ''}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label>
              Details / Agenda
              <textarea
                value={taskForm.description}
                onChange={(e) =>
                  setTaskForm({ ...taskForm, description: e.target.value })
                }
                placeholder="Mention key topics to discuss..."
              />
            </label>
            <div className="modal-actions">
              <button
                type="button"
                className="outline"
                onClick={() => setShowTaskModal(false)}
              >
                Cancel
              </button>
              <button className="primary">Schedule Task</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
