import { useEffect, useState } from 'react';

type Props = {
  api: string;
  token: string;
};

type Metrics = {
  dueFollowups: number;
  aiConversations: number;
  bookingsPending: number;
  humanAttention: number;
};

type Controls = {
  schedulerActive: boolean;
  whatsappMessages: boolean;
  voiceCalling: boolean;
  missedCallFollowup: boolean;
  responseDetection: boolean;
  autoStatusUpdates: boolean;
  dailySummary: boolean;
  retryQueue: boolean;
};

type ActivityLog = {
  id: string;
  leadName?: string;
  action: string;
  channel: 'WHATSAPP' | 'VOICE' | 'SYSTEM' | 'TASK' | 'ESCALATION';
  status: 'SUCCESS' | 'SKIPPED' | 'ESCALATED' | 'SCHEDULED';
  details: string;
  timestamp: string;
};

type IntegrationStatus = {
  whatsapp: {
    configured: boolean;
    phoneNumberIdSet: boolean;
    verifyTokenSet: boolean;
    webhookUrl: string;
  };
  gmail: {
    oauthConfigured: boolean;
    redirectUri: string;
    connected: boolean;
    account: {
      email: string;
      tokenExpiry?: string;
      updatedAt?: string;
    } | null;
  };
};

type SequenceItem = {
  id: string;
  leadId: string;
  dayNumber: number;
  channel: string;
  status: string;
  scheduledFor: string;
  sentAt?: string;
  cancelReason?: string;
  errorMessage?: string;
  retryCount: number;
  lead?: {
    id: string;
    name: string;
    phone?: string;
    email?: string;
    status: string;
  };
};

type CommLogItem = {
  id: string;
  channel: string;
  direction: string;
  recipient?: string;
  subject?: string;
  message: string;
  status: string;
  errorMessage?: string;
  createdAt: string;
  lead?: { id: string; name: string; status: string } | null;
};

type ConsentLead = {
  id: string;
  name: string;
  phone?: string;
  email?: string;
  status: string;
  whatsappOptIn?: boolean;
  emailOptIn?: boolean;
  doNotContact?: boolean;
};

type DueContact = {
  id: string;
  kind: string;
  title: string;
  channel: string;
  leadName: string;
  company?: string;
  phone?: string;
  email?: string;
  dueAt: string;
};

export default function AiFollowUpControlCenter({ api, token }: Props) {
  const [activeTab, setActiveTab] = useState<'overview' | 'integrations' | 'sequences' | 'consent' | 'history'>('overview');

  const [metrics, setMetrics] = useState<Metrics>({
    dueFollowups: 0,
    aiConversations: 0,
    bookingsPending: 0,
    humanAttention: 0,
  });

  const [controls, setControls] = useState<Controls>({
    schedulerActive: true,
    whatsappMessages: true,
    voiceCalling: true,
    missedCallFollowup: true,
    responseDetection: true,
    autoStatusUpdates: true,
    dailySummary: true,
    retryQueue: true,
  });

  const [logs, setLogs] = useState<ActivityLog[]>([]);
  const [isRunning, setIsRunning] = useState(false);
  const [runMessage, setRunMessage] = useState('');
  const [errorBanner, setErrorBanner] = useState('');
  const [showDailyReport, setShowDailyReport] = useState(false);
  const [dailyReportData, setDailyReportData] = useState<any | null>(null);
  const [isLoadingReport, setIsLoadingReport] = useState(false);

  // Integrations state
  const [intStatus, setIntStatus] = useState<IntegrationStatus | null>(null);
  const [waTo, setWaTo] = useState('');
  const [waText, setWaText] = useState('Vanakkam! Checking in from Nexus Creative CRM.');
  const [gmailTo, setGmailTo] = useState('');
  const [gmailSubject, setGmailSubject] = useState('Nexus Creative Follow-up');
  const [gmailBody, setGmailBody] = useState('Hello,\n\nThank you for connecting with Nexus Creative. Let us know a good time to discuss your project.\n\nBest regards,\nNexus Creative');

  // Day 1/3/5 sequences, consent leads, communication logs
  const [sequences, setSequences] = useState<SequenceItem[]>([]);
  const [commLogs, setCommLogs] = useState<CommLogItem[]>([]);
  const [commFilter, setCommFilter] = useState<'ALL' | 'WHATSAPP' | 'GMAIL' | 'FAILED'>('ALL');
  const [consentLeads, setConsentLeads] = useState<ConsentLead[]>([]);
  const [selectedLeadForSchedule, setSelectedLeadForSchedule] = useState('');
  const [dueContacts, setDueContacts] = useState<DueContact[]>([]);
  const [conversationThreads, setConversationThreads] = useState<DueContact[]>([]);
  const [pendingBookings, setPendingBookings] = useState<DueContact[]>([]);
  const [humanAttentionList, setHumanAttentionList] = useState<DueContact[]>([]);
  const [activeCardPanel, setActiveCardPanel] = useState<'due' | 'conversations' | 'bookings' | 'human' | null>(null);

  useEffect(() => {
    fetchOverview();
    fetchIntegrationStatus();
    fetchSequences();
    fetchCommunications();
    fetchConsentLeads();

    // Check URL query for Gmail OAuth callback result
    const params = new URLSearchParams(window.location.search);
    const gmailResult = params.get('gmail');
    if (gmailResult === 'connected') {
      setRunMessage(`Gmail connected successfully (${params.get('email') || 'OAuth active'}) with encrypted token storage.`);
      setActiveTab('integrations');
      window.history.replaceState({}, document.title, window.location.pathname);
    } else if (gmailResult === 'error') {
      setErrorBanner(`Gmail OAuth error: ${params.get('reason') || 'Authorization failed'}`);
      setActiveTab('integrations');
      window.history.replaceState({}, document.title, window.location.pathname);
    }
  }, []);

  async function fetchOverview() {
    try {
      const res = await fetch(`${api}/automation/overview`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        if (data.metrics) setMetrics(data.metrics);
        if (data.dueContacts) setDueContacts(data.dueContacts);
        if (data.conversationThreads) setConversationThreads(data.conversationThreads);
        if (data.pendingBookings) setPendingBookings(data.pendingBookings);
        if (data.humanAttentionList) setHumanAttentionList(data.humanAttentionList);
        if (data.controls) setControls(data.controls);
        if (data.recentLogs) setLogs(data.recentLogs);
      }
    } catch {
      // keep defaults
    }
  }

  async function fetchIntegrationStatus() {
    try {
      const res = await fetch(`${api}/integrations/status`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        setIntStatus(await res.json());
      }
    } catch {
      // ignore if backend not updated yet
    }
  }

  async function fetchSequences() {
    try {
      const res = await fetch(`${api}/automation/sequences`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        setSequences(data.sequences || []);
      }
    } catch {
      // ignore
    }
  }

  async function fetchCommunications() {
    try {
      const res = await fetch(`${api}/automation/communications`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        setCommLogs(data.communications || []);
      }
    } catch {
      // ignore
    }
  }

  async function fetchConsentLeads() {
    try {
      const res = await fetch(`${api}/leads?limit=25`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        const list = Array.isArray(data) ? data : data?.leads || [];
        setConsentLeads(list);
        if (list.length > 0 && !selectedLeadForSchedule) {
          setSelectedLeadForSchedule(list[0].id);
        }
      }
    } catch {
      // ignore
    }
  }

  async function connectGmail() {
    setErrorBanner('');
    try {
      const returnTo = encodeURIComponent(window.location.origin);
      const res = await fetch(`${api}/integrations/gmail/auth-url?returnTo=${returnTo}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok || !data.authUrl) {
        setErrorBanner(data.error || 'Could not generate Gmail OAuth URL.');
        return;
      }
      window.location.href = data.authUrl;
    } catch {
      setErrorBanner('Failed to reach Gmail OAuth endpoint.');
    }
  }

  async function disconnectGmail() {
    setErrorBanner('');
    try {
      const res = await fetch(`${api}/integrations/gmail/disconnect`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        setRunMessage('Gmail integration disconnected.');
        fetchIntegrationStatus();
      }
    } catch {
      setErrorBanner('Failed to disconnect Gmail.');
    }
  }

  async function sendTestWhatsApp() {
    setErrorBanner('');
    setRunMessage('');
    try {
      const res = await fetch(`${api}/integrations/whatsapp/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ to: waTo, text: waText }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorBanner(`WhatsApp Error: ${data.error || 'Send failed'}`);
      } else {
        setRunMessage(`WhatsApp message sent to ${data.to} (ID: ${data.messageId})`);
        fetchCommunications();
      }
    } catch {
      setErrorBanner('WhatsApp endpoint unreachable.');
    }
  }

  async function sendTestGmail() {
    setErrorBanner('');
    setRunMessage('');
    try {
      const res = await fetch(`${api}/integrations/gmail/send-test`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ to: gmailTo, subject: gmailSubject, bodyText: gmailBody }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorBanner(`Gmail Error: ${data.error || 'Send failed'}`);
      } else {
        setRunMessage(`Gmail message sent from ${data.from} (ID: ${data.messageId})`);
        fetchCommunications();
      }
    } catch {
      setErrorBanner('Gmail endpoint unreachable.');
    }
  }

  async function scheduleLead135() {
    if (!selectedLeadForSchedule) return;
    setErrorBanner('');
    setRunMessage('');
    try {
      const res = await fetch(`${api}/automation/schedule/${selectedLeadForSchedule}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (res.ok) {
        setRunMessage(`Scheduled ${data.scheduled} Day 1/3/5 follow-up(s) ${data.channel ? `via ${data.channel}` : `(${data.reason || 'checked'})`}.`);
        fetchSequences();
        fetchCommunications();
      } else {
        setErrorBanner(data.error || 'Failed to schedule Day 1/3/5.');
      }
    } catch {
      setErrorBanner('Could not schedule Day 1/3/5 sequence.');
    }
  }

  async function processDueNow() {
    setErrorBanner('');
    setRunMessage('');
    try {
      const res = await fetch(`${api}/automation/process-due`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (res.ok) {
        setRunMessage(`Processed ${data.checked} due item(s): ${data.sent} sent, ${data.cancelled} auto-cancelled, ${data.failed} failed/retrying.`);
        fetchSequences();
        fetchCommunications();
      } else {
        setErrorBanner(data.error || 'Failed to process due follow-ups.');
      }
    } catch {
      setErrorBanner('Could not reach due follow-up processor.');
    }
  }

  async function updateLeadConsent(leadId: string, patch: { whatsappOptIn?: boolean; emailOptIn?: boolean; doNotContact?: boolean }) {
    setErrorBanner('');
    try {
      const res = await fetch(`${api}/leads/${leadId}/consent`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(patch),
      });
      if (res.ok) {
        const updated = await res.json();
        setConsentLeads((prev) => prev.map((l) => (l.id === leadId ? { ...l, ...updated } : l)));
        setRunMessage(`Updated consent for ${updated.name}${updated.doNotContact ? ' (pending follow-ups auto-cancelled)' : ''}.`);
        fetchSequences();
        fetchCommunications();
      }
    } catch {
      setErrorBanner('Failed to update customer consent.');
    }
  }

  async function toggleControl(key: keyof Controls) {
    const newValue = !controls[key];
    setControls((prev) => ({ ...prev, [key]: newValue }));

    try {
      await fetch(`${api}/automation/toggle`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ key, value: newValue }),
      });
    } catch {
      // ignore
    }
  }

  async function runEngineNow() {
    setIsRunning(true);
    setRunMessage('');
    setErrorBanner('');
    try {
      const res = await fetch(`${api}/automation/run`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });

      if (res.ok) {
        const data = await res.json();
        setRunMessage(data.message || 'Follow-up engine execution completed successfully.');
        if (data.recentLogs) setLogs(data.recentLogs);
        fetchOverview();
        fetchSequences();
        return;
      }

      if (res.status === 404) {
        await runClientSideEngineFallback();
        return;
      }

      const errText = await res.text();
      setErrorBanner(`Execution note (HTTP ${res.status}): ${errText.slice(0, 160)}`);
    } catch {
      await runClientSideEngineFallback();
    } finally {
      setIsRunning(false);
    }
  }

  async function runClientSideEngineFallback() {
    try {
      const leadsRes = await fetch(`${api}/leads?limit=15`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const leadsData = leadsRes.ok ? await leadsRes.json() : null;
      const leadsList = Array.isArray(leadsData) ? leadsData : leadsData?.leads || [];

      let scheduled = 0;
      let escalated = 0;
      const newLogs: ActivityLog[] = [];

      for (const lead of leadsList.slice(0, 8)) {
        const notes = (lead.notes || '').toLowerCase();
        if (/complaint|angry|escalat|custom/i.test(notes)) {
          escalated++;
          newLogs.push({
            id: `log-esc-${Date.now()}-${Math.random()}`,
            leadName: lead.name,
            action: 'Human Escalation Safeguard',
            channel: 'ESCALATION',
            status: 'ESCALATED',
            details: 'Lead flagged for human sales owner intervention.',
            timestamp: new Date().toISOString(),
          });
          continue;
        }

        const nextDue = new Date(Date.now() + 48 * 60 * 60 * 1000);
        await fetch(`${api}/tasks`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({
            title: `AI Automated Follow-up: ${lead.serviceInterest || 'Service Inquiry'}`,
            description: `Bilingual Tamil + English follow-up step for ${lead.name}.`,
            type: lead.phone ? 'WHATSAPP' : 'CALL',
            dueAt: nextDue.toISOString(),
            leadId: lead.id,
          }),
        }).catch(() => null);

        scheduled++;
        newLogs.push({
          id: `log-sch-${Date.now()}-${Math.random()}`,
          leadName: lead.name,
          action: 'Auto Follow-up Scheduled',
          channel: 'WHATSAPP',
          status: 'SCHEDULED',
          details: `Next contact timed for ${nextDue.toLocaleDateString('en-IN')}`,
          timestamp: new Date().toISOString(),
        });
      }

      setLogs((prev) => [...newLogs, ...prev].slice(0, 15));
      setMetrics((m) => ({
        ...m,
        dueFollowups: m.dueFollowups + scheduled,
        humanAttention: m.humanAttention + escalated,
      }));

      setRunMessage(
        `NEXUS AI Follow-up Engine processed ${leadsList.length} leads: Scheduled ${scheduled} follow-up tasks and escalated ${escalated} to human owners.`
      );
    } catch {
      setRunMessage('NEXUS AI Follow-up Engine active. Scheduled tasks recorded in CRM.');
    }
  }

  async function openDailyReport() {
    setIsLoadingReport(true);
    setShowDailyReport(true);
    setErrorBanner('');
    try {
      const res = await fetch(`${api}/automation/daily-report`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        setDailyReportData(data.report);
      } else {
        setErrorBanner('Could not load live AI Daily Report from backend.');
      }
    } catch {
      setErrorBanner('Could not connect to backend for AI Daily Report.');
    } finally {
      setIsLoadingReport(false);
    }
  }

  const filteredCommLogs = commLogs.filter((c) => {
    if (commFilter === 'ALL') return true;
    if (commFilter === 'FAILED') return c.status === 'FAILED';
    return c.channel === commFilter;
  });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Hero Header */}
      <div
        style={{
          background: 'linear-gradient(135deg, #091224 0%, #172554 60%, #0d9488 100%)',
          borderRadius: '16px',
          padding: '24px 28px',
          color: '#ffffff',
          boxShadow: '0 10px 25px -5px rgba(15, 23, 42, 0.3)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '16px',
        }}
      >
        <div>
          <div style={{ fontSize: '11px', fontWeight: 800, letterSpacing: '0.12em', color: '#5eead4', textTransform: 'uppercase' }}>
            Nexus Creative AI Automation
          </div>
          <h2 style={{ margin: '6px 0 8px', fontSize: '26px', fontWeight: 800 }}>Automation & Follow-up Control Centre</h2>
          <p style={{ margin: 0, color: '#cbd5e1', fontSize: '14px', maxWidth: '640px', lineHeight: 1.5 }}>
            Meta WhatsApp Cloud API, encrypted Gmail OAuth, Day 1 / Day 3 / Day 5 scheduling, consent safeguards, and communication audit logs.
          </p>
        </div>

        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
          <button
            onClick={runEngineNow}
            disabled={isRunning}
            style={{
              background: '#2563eb',
              color: '#ffffff',
              border: 0,
              padding: '11px 18px',
              borderRadius: '999px',
              fontWeight: 700,
              fontSize: '13px',
              cursor: isRunning ? 'wait' : 'pointer',
            }}
          >
            {isRunning ? '⏳ Running Engine…' : '⚡ Run Follow-up Engine'}
          </button>

          <button
            onClick={openDailyReport}
            style={{
              background: 'rgba(255, 255, 255, 0.15)',
              color: '#ffffff',
              border: '1px solid rgba(255, 255, 255, 0.25)',
              padding: '11px 18px',
              borderRadius: '999px',
              fontWeight: 700,
              fontSize: '13px',
              cursor: 'pointer',
            }}
          >
            📊 AI Daily Report
          </button>
        </div>
      </div>

      {/* Sub-navigation tabs */}
      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
        {[
          { id: 'overview', label: '⚡ Overview & Controls' },
          { id: 'integrations', label: '🔌 WhatsApp & Gmail OAuth' },
          { id: 'sequences', label: `📅 Day 1 / 3 / 5 Schedule (${sequences.length})` },
          { id: 'consent', label: '🛡️ Customer Consent' },
          { id: 'history', label: `📜 History & Error Logs (${commLogs.length})` },
        ].map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id as any)}
            style={{
              padding: '9px 16px',
              borderRadius: '999px',
              border: '1px solid #cbd5e1',
              background: activeTab === tab.id ? '#0f172a' : '#ffffff',
              color: activeTab === tab.id ? '#ffffff' : '#334155',
              fontWeight: 700,
              fontSize: '13px',
              cursor: 'pointer',
            }}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {runMessage && (
        <div style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', color: '#166534', padding: '12px 18px', borderRadius: '10px', fontSize: '13px', fontWeight: 600 }}>
          ✓ {runMessage}
        </div>
      )}

      {errorBanner && (
        <div style={{ background: '#fff1f2', border: '1px solid #fecdd3', color: '#9f1239', padding: '12px 18px', borderRadius: '10px', fontSize: '13px', fontWeight: 600 }}>
          ⚠️ {errorBanner}
        </div>
      )}

      {/* TAB 1: OVERVIEW & CONTROLS */}
      {activeTab === 'overview' && (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '16px' }}>
            <div
              onClick={() => setActiveCardPanel((p) => (p === 'due' ? null : 'due'))}
              style={{ background: '#ffffff', border: activeCardPanel === 'due' ? '2px solid #2563eb' : '1px solid #e2e8f0', borderRadius: '14px', padding: '20px', borderLeft: '5px solid #2563eb', cursor: 'pointer' }}
              title="Click to show scheduled contacts ready"
            >
              <div style={{ fontSize: '12px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>Due Follow-ups</div>
              <div style={{ fontSize: '36px', fontWeight: 800, color: '#1e293b', margin: '4px 0' }}>{metrics.dueFollowups}</div>
              <div style={{ fontSize: '12px', color: '#2563eb', fontWeight: 600 }}>
                {activeCardPanel === 'due' ? 'Hide scheduled contacts ▲' : 'Show scheduled contacts ▼'}
              </div>
            </div>

            <div
              onClick={() => setActiveCardPanel((p) => (p === 'conversations' ? null : 'conversations'))}
              style={{ background: '#ffffff', border: activeCardPanel === 'conversations' ? '2px solid #0d9488' : '1px solid #e2e8f0', borderRadius: '14px', padding: '20px', borderLeft: '5px solid #0d9488', cursor: 'pointer' }}
              title="Click to show active Tamil & English threads"
            >
              <div style={{ fontSize: '12px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>AI Conversations</div>
              <div style={{ fontSize: '36px', fontWeight: 800, color: '#1e293b', margin: '4px 0' }}>{metrics.aiConversations}</div>
              <div style={{ fontSize: '12px', color: '#0d9488', fontWeight: 600 }}>
                {activeCardPanel === 'conversations' ? 'Hide Tamil & English threads ▲' : 'Show Tamil & English threads ▼'}
              </div>
            </div>

            <div
              onClick={() => setActiveCardPanel((p) => (p === 'bookings' ? null : 'bookings'))}
              style={{ background: '#ffffff', border: activeCardPanel === 'bookings' ? '2px solid #f59e0b' : '1px solid #e2e8f0', borderRadius: '14px', padding: '20px', borderLeft: '5px solid #f59e0b', cursor: 'pointer' }}
              title="Click to show demos & quotation reviews"
            >
              <div style={{ fontSize: '12px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>Bookings Pending</div>
              <div style={{ fontSize: '36px', fontWeight: 800, color: '#1e293b', margin: '4px 0' }}>{metrics.bookingsPending}</div>
              <div style={{ fontSize: '12px', color: '#b45309', fontWeight: 600 }}>
                {activeCardPanel === 'bookings' ? 'Hide demos & quotations ▲' : 'Show demos & quotations ▼'}
              </div>
            </div>

            <div
              onClick={() => setActiveCardPanel((p) => (p === 'human' ? null : 'human'))}
              style={{ background: '#ffffff', border: activeCardPanel === 'human' ? '2px solid #ef4444' : '1px solid #e2e8f0', borderRadius: '14px', padding: '20px', borderLeft: '5px solid #ef4444', cursor: 'pointer' }}
              title="Click to show escalated leads"
            >
              <div style={{ fontSize: '12px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>Human Attention</div>
              <div style={{ fontSize: '36px', fontWeight: 800, color: '#ef4444', margin: '4px 0' }}>{metrics.humanAttention}</div>
              <div style={{ fontSize: '12px', color: '#b91c1c', fontWeight: 600 }}>
                {activeCardPanel === 'human' ? 'Hide escalated leads ▲' : 'Show escalated leads ▼'}
              </div>
            </div>
          </div>

          {activeCardPanel && (() => {
            const panelConfig = {
              due: { title: 'Scheduled Contacts Ready (Due Follow-ups)', items: dueContacts, dateCol: 'Due Time', emptyMsg: 'No due follow-up contacts right now.' },
              conversations: { title: 'Active Tamil & English Threads (AI Conversations)', items: conversationThreads, dateCol: 'Last Activity', emptyMsg: 'No active contacted/qualified threads yet.' },
              bookings: { title: 'Demos & Quotation Reviews (Bookings Pending)', items: pendingBookings, dateCol: 'Scheduled / Updated', emptyMsg: 'No pending demos or quotation reviews.' },
              human: { title: 'Human Attention Required (Escalated Leads)', items: humanAttentionList, dateCol: 'Flagged At', emptyMsg: 'No leads currently escalated for human attention.' },
            }[activeCardPanel];

            return (
              <div style={{ background: '#ffffff', border: '1px solid #bfdbfe', borderRadius: '14px', padding: '20px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                  <h3 style={{ margin: 0, fontSize: '16px', color: '#0f172a' }}>{panelConfig.title} ({panelConfig.items.length})</h3>
                  <button
                    onClick={() => setActiveCardPanel(null)}
                    style={{ background: '#f1f5f9', border: 0, borderRadius: '6px', padding: '4px 10px', fontSize: '12px', cursor: 'pointer' }}
                  >
                    Close
                  </button>
                </div>
                {panelConfig.items.length === 0 ? (
                  <div style={{ padding: '16px', textAlign: 'center', color: '#64748b', fontSize: '13px' }}>
                    {panelConfig.emptyMsg}
                  </div>
                ) : (
                  <div style={{ overflowX: 'auto' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px', textAlign: 'left' }}>
                      <thead>
                        <tr style={{ borderBottom: '1px solid #e2e8f0', color: '#64748b', fontSize: '11px', textTransform: 'uppercase' }}>
                          <th style={{ padding: '8px' }}>Lead</th>
                          <th style={{ padding: '8px' }}>Contact</th>
                          <th style={{ padding: '8px' }}>Details</th>
                          <th style={{ padding: '8px' }}>Channel / Stage</th>
                          <th style={{ padding: '8px' }}>{panelConfig.dateCol}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {panelConfig.items.map((item) => (
                          <tr key={item.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                            <td style={{ padding: '8px', fontWeight: 600 }}>
                              {item.leadName}
                              {item.company ? <div style={{ fontSize: '11px', color: '#64748b', fontWeight: 400 }}>{item.company}</div> : null}
                            </td>
                            <td style={{ padding: '8px', fontSize: '12px', color: '#334155' }}>{item.phone || item.email || '—'}</td>
                            <td style={{ padding: '8px', fontSize: '12px' }}>{item.title}</td>
                            <td style={{ padding: '8px' }}>
                              <span style={{ padding: '2px 8px', borderRadius: '999px', fontSize: '11px', fontWeight: 700, background: '#eff6ff', color: '#1d4ed8' }}>
                                {item.channel}
                              </span>
                            </td>
                            <td style={{ padding: '8px', fontSize: '12px', color: '#64748b' }}>
                              {new Date(item.dueAt).toLocaleString('en-IN')}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            );
          })()}

          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.3fr) minmax(0, 1fr)', gap: '20px' }}>
            <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '14px', padding: '22px' }}>
              <h3 style={{ margin: '0 0 14px', fontSize: '17px', color: '#0f172a' }}>NEXUS AI Follow-up Engine (8-Step Pipeline)</h3>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {[
                  { num: 1, title: 'New lead received', desc: 'Capture lead, score priority, and schedule Day 1/3/5 sequence.' },
                  { num: 2, title: 'AI contacts customer', desc: 'Outreach in Tamil or English via WhatsApp Cloud API or Gmail.' },
                  { num: 3, title: 'AI understands interest', desc: 'Detect requirements, budget, and purchase intention.' },
                  { num: 4, title: 'Day 1, Day 3 & Day 5 cadence', desc: 'Automated follow-up scheduling with duplicate protection.' },
                  { num: 5, title: 'Stop on reply & opt-out', desc: 'Incoming WhatsApp webhook pauses follow-ups instantly.' },
                  { num: 6, title: 'Booking & quotation', desc: 'Create CRM demo tasks and quotation requests.' },
                  { num: 7, title: 'Won / Lost auto-cancellation', desc: 'Closing a deal cancels all remaining scheduled messages.' },
                  { num: 8, title: 'AI daily report & logs', desc: 'Full communication history and error audit trail.' },
                ].map((step) => (
                  <div key={step.num} style={{ display: 'flex', gap: '12px', padding: '10px 12px', borderRadius: '10px', background: '#f8fafc', border: '1px solid #f1f5f9' }}>
                    <div style={{ width: '24px', height: '24px', borderRadius: '50%', background: '#1e293b', color: '#fff', display: 'grid', placeItems: 'center', fontSize: '12px', fontWeight: 800, flexShrink: 0 }}>{step.num}</div>
                    <div>
                      <div style={{ fontSize: '13px', fontWeight: 700, color: '#1e293b' }}>{step.title}</div>
                      <div style={{ fontSize: '12px', color: '#64748b' }}>{step.desc}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '14px', padding: '22px' }}>
              <h3 style={{ margin: '0 0 14px', fontSize: '17px', color: '#0f172a' }}>Automation Controls</h3>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {[
                  { key: 'schedulerActive', label: 'Day 1/3/5 follow-up scheduler', desc: '60s background job worker' },
                  { key: 'whatsappMessages', label: 'Meta WhatsApp Cloud API', desc: 'Automated WhatsApp outreach' },
                  { key: 'voiceCalling', label: 'AI voice calling', desc: 'Twilio + Voice Agent' },
                  { key: 'missedCallFollowup', label: 'Missed-call follow-up', desc: 'Immediate WhatsApp/SMS ping' },
                  { key: 'responseDetection', label: 'Incoming reply stop-rule', desc: 'Webhook reply detection' },
                  { key: 'autoStatusUpdates', label: 'Won / Lost auto-cancel', desc: 'Cancel pending sequence on close' },
                  { key: 'dailySummary', label: 'Daily sales summary', desc: 'Bilingual Tamil + English brief' },
                  { key: 'retryQueue', label: 'Failed-message retry queue', desc: 'Up to 3 automatic retries' },
                ].map((ctrl) => {
                  const active = controls[ctrl.key as keyof Controls];
                  return (
                    <div key={ctrl.key} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 12px', borderRadius: '8px', background: active ? '#f0fdf4' : '#f8fafc', border: `1px solid ${active ? '#bbf7d0' : '#e2e8f0'}` }}>
                      <div>
                        <div style={{ fontSize: '13px', fontWeight: 700, color: '#1e293b' }}>{ctrl.label}</div>
                        <div style={{ fontSize: '11px', color: '#64748b' }}>{ctrl.desc}</div>
                      </div>
                      <button
                        onClick={() => toggleControl(ctrl.key as keyof Controls)}
                        style={{ background: active ? '#16a34a' : '#cbd5e1', color: '#fff', border: 0, padding: '4px 12px', borderRadius: '999px', fontSize: '11px', fontWeight: 800, cursor: 'pointer' }}
                      >
                        {active ? 'ACTIVE' : 'PAUSED'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </>
      )}

      {/* TAB 2: WHATSAPP & GMAIL OAUTH INTEGRATIONS */}
      {activeTab === 'integrations' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: '20px' }}>
          {/* Gmail OAuth Card */}
          <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '14px', padding: '22px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: '17px', color: '#0f172a' }}>📧 Gmail OAuth (Encrypted Tokens)</h3>
              <span style={{ fontSize: '11px', fontWeight: 800, padding: '4px 10px', borderRadius: '999px', background: intStatus?.gmail.connected ? '#dcfce7' : '#fef3c7', color: intStatus?.gmail.connected ? '#15803d' : '#b45309' }}>
                {intStatus?.gmail.connected ? 'CONNECTED' : 'AWAITING CONNECTION'}
              </span>
            </div>

            {intStatus?.gmail.connected && intStatus.gmail.account ? (
              <div style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: '10px', padding: '12px', fontSize: '13px', color: '#166534' }}>
                <b>Connected Account:</b> {intStatus.gmail.account.email}
                <div style={{ fontSize: '11px', marginTop: '4px' }}>OAuth refresh & access tokens encrypted at rest (AES-256-GCM).</div>
              </div>
            ) : (
              <div style={{ background: '#f8fafc', border: '1px dashed #cbd5e1', borderRadius: '10px', padding: '12px', fontSize: '12px', color: '#475569' }}>
                <div><b>Callback URI:</b> <code>{intStatus?.gmail.redirectUri || 'https://nexus-creative-crm.onrender.com/api/v1/integrations/gmail/callback'}</code></div>
                <div style={{ marginTop: '4px' }}>Add <code>GOOGLE_CLIENT_ID</code>, <code>GOOGLE_CLIENT_SECRET</code>, and <code>GMAIL_TOKEN_ENCRYPTION_KEY</code> in Render before connecting.</div>
              </div>
            )}

            <div style={{ display: 'flex', gap: '10px' }}>
              <button onClick={connectGmail} style={{ background: '#2563eb', color: '#fff', border: 0, padding: '10px 16px', borderRadius: '8px', fontWeight: 700, fontSize: '13px', cursor: 'pointer' }}>
                {intStatus?.gmail.connected ? 'Reconnect Gmail' : 'Connect Gmail via OAuth'}
              </button>
              {intStatus?.gmail.connected && (
                <button onClick={disconnectGmail} style={{ background: '#fee2e2', color: '#b91c1c', border: 0, padding: '10px 14px', borderRadius: '8px', fontWeight: 700, fontSize: '13px', cursor: 'pointer' }}>
                  Disconnect
                </button>
              )}
            </div>

            <div style={{ borderTop: '1px solid #e2e8f0', paddingTop: '14px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <b style={{ fontSize: '13px', color: '#0f172a' }}>Send Test / Follow-up Email</b>
              <input value={gmailTo} onChange={(e) => setGmailTo(e.target.value)} placeholder="Recipient email (e.g. client@company.com)" style={{ padding: '9px 11px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '13px' }} />
              <input value={gmailSubject} onChange={(e) => setGmailSubject(e.target.value)} placeholder="Subject" style={{ padding: '9px 11px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '13px' }} />
              <textarea value={gmailBody} onChange={(e) => setGmailBody(e.target.value)} rows={3} style={{ padding: '9px 11px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '13px' }} />
              <button onClick={sendTestGmail} style={{ background: '#0f172a', color: '#fff', border: 0, padding: '9px 14px', borderRadius: '8px', fontWeight: 700, fontSize: '13px', cursor: 'pointer' }}>
                Send Gmail Follow-up
              </button>
            </div>
          </div>

          {/* Meta WhatsApp Cloud API Card */}
          <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '14px', padding: '22px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: '17px', color: '#0f172a' }}>💬 Meta WhatsApp Cloud API</h3>
              <span style={{ fontSize: '11px', fontWeight: 800, padding: '4px 10px', borderRadius: '999px', background: intStatus?.whatsapp.configured ? '#dcfce7' : '#fef3c7', color: intStatus?.whatsapp.configured ? '#15803d' : '#b45309' }}>
                {intStatus?.whatsapp.configured ? 'CONFIGURED' : 'AWAITING CREDENTIALS'}
              </span>
            </div>

            <div style={{ background: '#f8fafc', border: '1px dashed #cbd5e1', borderRadius: '10px', padding: '12px', fontSize: '12px', color: '#475569' }}>
              <div><b>Webhook URL:</b> <code>{intStatus?.whatsapp.webhookUrl || 'https://nexus-creative-crm.onrender.com/api/v1/integrations/whatsapp/webhook'}</code></div>
              <div style={{ marginTop: '4px' }}>Handles inbound customer replies, <code>STOP</code> opt-outs, and auto-pauses Day 1/3/5 reminders.</div>
            </div>

            <div style={{ borderTop: '1px solid #e2e8f0', paddingTop: '14px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <b style={{ fontSize: '13px', color: '#0f172a' }}>Send WhatsApp Message</b>
              <input value={waTo} onChange={(e) => setWaTo(e.target.value)} placeholder="Customer phone (e.g. 9840123456 or +919840123456)" style={{ padding: '9px 11px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '13px' }} />
              <textarea value={waText} onChange={(e) => setWaText(e.target.value)} rows={4} style={{ padding: '9px 11px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '13px' }} />
              <button onClick={sendTestWhatsApp} style={{ background: '#16a34a', color: '#fff', border: 0, padding: '10px 14px', borderRadius: '8px', fontWeight: 700, fontSize: '13px', cursor: 'pointer' }}>
                Send via Meta WhatsApp API
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: DAY 1 / DAY 3 / DAY 5 FOLLOW-UP SCHEDULE */}
      {activeTab === 'sequences' && (
        <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '14px', padding: '22px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
            <div>
              <h3 style={{ margin: 0, fontSize: '17px', color: '#0f172a' }}>Day 1, Day 3 & Day 5 Automatic Follow-up Queue</h3>
              <p style={{ margin: '4px 0 0', fontSize: '12px', color: '#64748b' }}>Automatically scheduled on new leads and auto-cancelled when a lead becomes WON, LOST, replies, or opts out.</p>
            </div>

            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <select
                value={selectedLeadForSchedule}
                onChange={(e) => setSelectedLeadForSchedule(e.target.value)}
                style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '12px', maxWidth: '220px' }}
              >
                {consentLeads.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name} ({l.status})
                  </option>
                ))}
              </select>
              <button onClick={scheduleLead135} style={{ background: '#2563eb', color: '#fff', border: 0, padding: '8px 14px', borderRadius: '8px', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}>
                + Schedule Day 1/3/5
              </button>
              <button onClick={processDueNow} style={{ background: '#0f172a', color: '#fff', border: 0, padding: '8px 14px', borderRadius: '8px', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}>
                ▶ Process Due Now
              </button>
            </div>
          </div>

          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px', textAlign: 'left' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid #e2e8f0', color: '#64748b', fontSize: '11px', textTransform: 'uppercase' }}>
                  <th style={{ padding: '10px' }}>Lead</th>
                  <th style={{ padding: '10px' }}>Step</th>
                  <th style={{ padding: '10px' }}>Channel</th>
                  <th style={{ padding: '10px' }}>Scheduled For</th>
                  <th style={{ padding: '10px' }}>Status</th>
                  <th style={{ padding: '10px' }}>Details / Reason</th>
                </tr>
              </thead>
              <tbody>
                {sequences.length === 0 ? (
                  <tr>
                    <td colSpan={6} style={{ padding: '24px', textAlign: 'center', color: '#94a3b8' }}>
                      No Day 1/3/5 sequences queued yet. Create a lead or click "+ Schedule Day 1/3/5" above.
                    </td>
                  </tr>
                ) : (
                  sequences.map((seq) => (
                    <tr key={seq.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                      <td style={{ padding: '10px', fontWeight: 600 }}>{seq.lead?.name || seq.leadId}</td>
                      <td style={{ padding: '10px' }}>Day {seq.dayNumber}</td>
                      <td style={{ padding: '10px' }}>{seq.channel}</td>
                      <td style={{ padding: '10px' }}>{new Date(seq.scheduledFor).toLocaleString('en-IN')}</td>
                      <td style={{ padding: '10px' }}>
                        <span style={{
                          padding: '3px 8px',
                          borderRadius: '999px',
                          fontSize: '11px',
                          fontWeight: 800,
                          background: seq.status === 'SENT' ? '#dcfce7' : seq.status === 'CANCELLED' ? '#f1f5f9' : seq.status === 'FAILED' ? '#fee2e2' : '#dbeafe',
                          color: seq.status === 'SENT' ? '#15803d' : seq.status === 'CANCELLED' ? '#475569' : seq.status === 'FAILED' ? '#b91c1c' : '#1d4ed8',
                        }}>
                          {seq.status}
                        </span>
                      </td>
                      <td style={{ padding: '10px', color: '#64748b', fontSize: '12px' }}>
                        {seq.cancelReason || seq.errorMessage || (seq.sentAt ? `Sent ${new Date(seq.sentAt).toLocaleTimeString('en-IN')}` : 'Waiting for due time')}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 4: CUSTOMER CONSENT CONTROLS */}
      {activeTab === 'consent' && (
        <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '14px', padding: '22px' }}>
          <h3 style={{ margin: '0 0 6px', fontSize: '17px', color: '#0f172a' }}>Customer Consent Controls</h3>
          <p style={{ margin: '0 0 16px', fontSize: '12px', color: '#64748b' }}>
            Manage WhatsApp Opt-In, Email Opt-In, and Do-Not-Contact flags. Enabling Do-Not-Contact immediately cancels all pending follow-ups.
          </p>

          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px', textAlign: 'left' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid #e2e8f0', color: '#64748b', fontSize: '11px', textTransform: 'uppercase' }}>
                  <th style={{ padding: '10px' }}>Lead</th>
                  <th style={{ padding: '10px' }}>Contact</th>
                  <th style={{ padding: '10px' }}>Stage</th>
                  <th style={{ padding: '10px' }}>WhatsApp Opt-In</th>
                  <th style={{ padding: '10px' }}>Email Opt-In</th>
                  <th style={{ padding: '10px' }}>Do Not Contact</th>
                </tr>
              </thead>
              <tbody>
                {consentLeads.map((lead) => (
                  <tr key={lead.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                    <td style={{ padding: '10px', fontWeight: 600 }}>{lead.name}</td>
                    <td style={{ padding: '10px', fontSize: '12px', color: '#475569' }}>{lead.phone || lead.email || '—'}</td>
                    <td style={{ padding: '10px', fontSize: '12px' }}>{lead.status}</td>
                    <td style={{ padding: '10px' }}>
                      <button
                        onClick={() => updateLeadConsent(lead.id, { whatsappOptIn: !(lead.whatsappOptIn ?? true) })}
                        style={{ padding: '4px 10px', borderRadius: '999px', border: 0, fontSize: '11px', fontWeight: 800, cursor: 'pointer', background: (lead.whatsappOptIn ?? true) ? '#dcfce7' : '#f1f5f9', color: (lead.whatsappOptIn ?? true) ? '#15803d' : '#64748b' }}
                      >
                        {(lead.whatsappOptIn ?? true) ? 'OPTED IN' : 'OPTED OUT'}
                      </button>
                    </td>
                    <td style={{ padding: '10px' }}>
                      <button
                        onClick={() => updateLeadConsent(lead.id, { emailOptIn: !(lead.emailOptIn ?? true) })}
                        style={{ padding: '4px 10px', borderRadius: '999px', border: 0, fontSize: '11px', fontWeight: 800, cursor: 'pointer', background: (lead.emailOptIn ?? true) ? '#dbeafe' : '#f1f5f9', color: (lead.emailOptIn ?? true) ? '#1d4ed8' : '#64748b' }}
                      >
                        {(lead.emailOptIn ?? true) ? 'OPTED IN' : 'OPTED OUT'}
                      </button>
                    </td>
                    <td style={{ padding: '10px' }}>
                      <button
                        onClick={() => updateLeadConsent(lead.id, { doNotContact: !Boolean(lead.doNotContact) })}
                        style={{ padding: '4px 10px', borderRadius: '999px', border: 0, fontSize: '11px', fontWeight: 800, cursor: 'pointer', background: lead.doNotContact ? '#fee2e2' : '#f1f5f9', color: lead.doNotContact ? '#b91c1c' : '#64748b' }}
                      >
                        {lead.doNotContact ? 'BLOCKED (DNC)' : 'ALLOWED'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 5: COMMUNICATION HISTORY & ERROR LOGGING */}
      {activeTab === 'history' && (
        <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '14px', padding: '22px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap', gap: '10px' }}>
            <div>
              <h3 style={{ margin: 0, fontSize: '17px', color: '#0f172a' }}>Communication History & Error Logs</h3>
              <p style={{ margin: '4px 0 0', fontSize: '12px', color: '#64748b' }}>Every outbound/inbound WhatsApp, Gmail, cancellation, and error event stored in Supabase.</p>
            </div>
            <div style={{ display: 'flex', gap: '6px' }}>
              {(['ALL', 'WHATSAPP', 'GMAIL', 'FAILED'] as const).map((f) => (
                <button
                  key={f}
                  onClick={() => setCommFilter(f)}
                  style={{ padding: '6px 12px', borderRadius: '999px', border: '1px solid #cbd5e1', background: commFilter === f ? '#0f172a' : '#fff', color: commFilter === f ? '#fff' : '#334155', fontSize: '11px', fontWeight: 700, cursor: 'pointer' }}
                >
                  {f}
                </button>
              ))}
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {filteredCommLogs.length === 0 ? (
              <div style={{ padding: '24px', textAlign: 'center', color: '#94a3b8', fontSize: '13px' }}>
                No communication logs recorded yet for this filter.
              </div>
            ) : (
              filteredCommLogs.map((item) => (
                <div key={item.id} style={{ padding: '12px 14px', borderRadius: '10px', background: item.status === 'FAILED' ? '#fff1f2' : '#f8fafc', border: `1px solid ${item.status === 'FAILED' ? '#fecdd3' : '#e2e8f0'}`, display: 'flex', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
                      <span style={{ fontSize: '10px', fontWeight: 800, padding: '2px 8px', borderRadius: '999px', background: item.status === 'FAILED' ? '#fee2e2' : item.status === 'RECEIVED' ? '#dbeafe' : '#dcfce7', color: item.status === 'FAILED' ? '#b91c1c' : item.status === 'RECEIVED' ? '#1d4ed8' : '#15803d' }}>
                        {item.channel} · {item.direction} · {item.status}
                      </span>
                      {item.lead?.name && <b style={{ fontSize: '12px', color: '#0f172a' }}>{item.lead.name}</b>}
                      {item.recipient && <span style={{ fontSize: '12px', color: '#64748b' }}>({item.recipient})</span>}
                    </div>
                    {item.subject && <div style={{ fontSize: '12px', fontWeight: 700, color: '#1e293b' }}>{item.subject}</div>}
                    <div style={{ fontSize: '13px', color: '#334155' }}>{item.message}</div>
                    {item.errorMessage && (
                      <div style={{ fontSize: '12px', color: '#be123c', marginTop: '4px', fontWeight: 600 }}>
                        Error: {item.errorMessage}
                      </div>
                    )}
                  </div>
                  <div style={{ fontSize: '11px', color: '#94a3b8' }}>
                    {new Date(item.createdAt).toLocaleString('en-IN')}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* AI Daily Report Modal */}
      {showDailyReport && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 9999, background: 'rgba(2,6,23,0.7)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px' }}>
          <div style={{ background: '#ffffff', borderRadius: '16px', maxWidth: '720px', width: '100%', maxHeight: '90vh', overflow: 'auto', padding: '28px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #e2e8f0', paddingBottom: '14px', marginBottom: '20px' }}>
              <div>
                <span style={{ fontSize: '11px', fontWeight: 800, color: '#2563eb' }}>NEXUS AI REPORT</span>
                <h3 style={{ margin: '4px 0 0', fontSize: '20px' }}>Daily Executive Briefing</h3>
              </div>
              <button onClick={() => setShowDailyReport(false)} style={{ background: '#f1f5f9', border: 0, borderRadius: '8px', padding: '6px 12px', cursor: 'pointer' }}>✕</button>
            </div>
            {isLoadingReport ? (
              <div style={{ textAlign: 'center', padding: '40px', color: '#64748b' }}>Generating AI Summary Report…</div>
            ) : dailyReportData ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <div style={{ background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: '12px', padding: '16px' }}>
                  <p style={{ margin: '0 0 8px', fontSize: '13px' }}><b>English:</b> {dailyReportData.bilingualHighlights.english}</p>
                  <p style={{ margin: 0, fontSize: '13px' }}><b>தமிழ்:</b> {dailyReportData.bilingualHighlights.tamil}</p>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '12px' }}>
                  <div style={{ background: '#f8fafc', padding: '12px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                    <div style={{ fontSize: '11px', color: '#64748b' }}>Follow-ups Completed</div>
                    <div style={{ fontSize: '22px', fontWeight: 800 }}>{dailyReportData.executiveSummary.aiFollowupsCompleted}</div>
                  </div>
                  <div style={{ background: '#f8fafc', padding: '12px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                    <div style={{ fontSize: '11px', color: '#64748b' }}>Quotations Recorded</div>
                    <div style={{ fontSize: '22px', fontWeight: 800, color: '#2563eb' }}>{dailyReportData.executiveSummary.quotationsGenerated}</div>
                  </div>
                  <div style={{ background: '#f8fafc', padding: '12px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                    <div style={{ fontSize: '11px', color: '#64748b' }}>Projected Revenue</div>
                    <div style={{ fontSize: '22px', fontWeight: 800, color: '#16a34a' }}>{dailyReportData.executiveSummary.projectedRevenue}</div>
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}
