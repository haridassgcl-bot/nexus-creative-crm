import { useEffect, useState } from 'react';
import VoiceAgent from './VoiceAgent';
import './voice-agent.css';

const API = import.meta.env.VITE_API_URL || 'https://nexus-creative-crm.onrender.com/api/v1';

export default function VoiceAgentWidget() {
  const [token, setToken] = useState('');
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const syncToken = () => setToken(localStorage.getItem('nexus_token') || '');
    syncToken();
    window.addEventListener('storage', syncToken);
    const poll = window.setInterval(syncToken, 1000);
    return () => {
      window.removeEventListener('storage', syncToken);
      window.clearInterval(poll);
    };
  }, []);

  useEffect(() => {
    if (!token) setOpen(false);
  }, [token]);

  if (!token) return null;

  return (
    <>
      <button className="voice-agent-launcher" onClick={() => setOpen((value) => !value)} aria-expanded={open} aria-label="Open NEXUS AI Voice Agent">
        <span className="voice-agent-launcher-icon">🎙️</span>
        <span>Voice Agent</span>
        <i />
      </button>
      {open && (
        <div className="voice-agent-overlay" role="dialog" aria-modal="true" aria-label="NEXUS AI Voice Agent">
          <div className="voice-agent-dialog">
            <div className="voice-agent-dialog-head">
              <div><b>NEXUS AI Voice Agent</b><small>Tamil + English · CRM-connected</small></div>
              <button onClick={() => setOpen(false)} aria-label="Close voice agent">×</button>
            </div>
            <VoiceAgent api={API} token={token} />
          </div>
        </div>
      )}
    </>
  );
}
