import { useEffect, useRef, useState } from 'react';

type Props = { api: string; token: string };
type TranscriptLine = { id: string; speaker: 'You' | 'Nexus AI'; text: string; time: string };

type RealtimeEvent = {
  type?: string;
  delta?: string;
  transcript?: string;
  item_id?: string;
  call_id?: string;
  name?: string;
  arguments?: string;
  item?: { id?: string; type?: string; call_id?: string; name?: string; arguments?: string };
};

export default function VoiceAgent({ api, token }: Props) {
  const [status, setStatus] = useState<'idle' | 'connecting' | 'connected' | 'error'>('idle');
  const [language, setLanguage] = useState<'auto' | 'ta' | 'en'>('auto');
  const [transcript, setTranscript] = useState<TranscriptLine[]>([]);
  const [error, setError] = useState('');
  const [lastAction, setLastAction] = useState('');
  const peerRef = useRef<RTCPeerConnection | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const channelRef = useRef<RTCDataChannel | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const handledCallsRef = useRef<Set<string>>(new Set());
  const statusRef = useRef(status);
  statusRef.current = status;

  useEffect(() => () => stopSession(), []);

  function addLine(speaker: TranscriptLine['speaker'], text: string, id?: string) {
    if (!text.trim()) return;
    setTranscript((current) => {
      if (id && current.some((line) => line.id === id && line.speaker === speaker)) {
        return current.map((line) => line.id === id && line.speaker === speaker ? { ...line, text: line.text + text } : line);
      }
      return [...current, { id: id || `${Date.now()}-${Math.random()}`, speaker, text, time: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) }].slice(-80);
    });
  }

  async function runTool(event: RealtimeEvent) {
    const callId = event.call_id || event.item?.call_id;
    const toolName = event.name || event.item?.name;
    const rawArgs = event.arguments || event.item?.arguments || '{}';
    if (!callId || !toolName || handledCallsRef.current.has(callId)) return;
    handledCallsRef.current.add(callId);

    let output: Record<string, unknown>;
    try {
      const args = JSON.parse(rawArgs);
      const response = await fetch(`${api}/voice/actions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ toolName, arguments: args })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error?.message || data.error || 'CRM action failed');
      output = data;
      setLastAction(String(data.message || 'CRM updated'));
    } catch (err) {
      output = { success: false, error: err instanceof Error ? err.message : 'CRM action failed' };
      setLastAction('CRM action needs attention');
    }

    const channel = channelRef.current;
    if (channel?.readyState === 'open') {
      channel.send(JSON.stringify({ type: 'conversation.item.create', item: { type: 'function_call_output', call_id: callId, output: JSON.stringify(output) } }));
      channel.send(JSON.stringify({ type: 'response.create' }));
    }
  }

  function onRealtimeEvent(event: RealtimeEvent) {
    switch (event.type) {
      case 'conversation.item.input_audio_transcription.completed':
        addLine('You', event.transcript || '', event.item_id);
        break;
      case 'response.output_audio_transcript.delta':
      case 'response.output_text.delta':
        addLine('Nexus AI', event.delta || '', event.item_id);
        break;
      case 'response.function_call_arguments.done':
        void runTool(event);
        break;
      case 'response.output_item.done':
        if (event.item?.type === 'function_call') void runTool({ ...event, ...event.item });
        break;
      case 'error':
        setError('The voice session reported an error. Please reconnect and try again.');
        break;
      default:
        break;
    }
  }

  async function startSession() {
    setError('');
    setLastAction('');
    setStatus('connecting');
    try {
      const sessionResponse = await fetch(`${api}/voice/session`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` }
      });
      const sessionData = await sessionResponse.json();
      if (!sessionResponse.ok || !sessionData.clientSecret) {
        // Surface the specific error code for diagnostics (e.g. invalid_api_key, model_not_found, insufficient_quota)
        const hint = sessionData.error || 'Could not create a voice session.';
        const code = sessionData.code ? ` [${sessionData.code}]` : '';
        throw new Error(hint + code);
      }

      const media = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = media;
      const peer = new RTCPeerConnection();
      peerRef.current = peer;
      media.getTracks().forEach((track) => peer.addTrack(track, media));
      peer.ontrack = (event) => {
        if (audioRef.current) {
          audioRef.current.srcObject = event.streams[0];
          void audioRef.current.play().catch(() => undefined);
        }
      };
      peer.onconnectionstatechange = () => {
        if (peer.connectionState === 'failed' || peer.connectionState === 'disconnected') {
          setStatus('error');
          setError('Voice connection lost. Please reconnect.');
        }
      };

      const channel = peer.createDataChannel('oai-events');
      channelRef.current = channel;
      channel.onmessage = (message) => {
        try { onRealtimeEvent(JSON.parse(message.data) as RealtimeEvent); } catch { /* Ignore non-JSON data channel messages. */ }
      };

      const offer = await peer.createOffer();
      if (!offer.sdp) throw new Error('The browser could not create an audio connection.');
      await peer.setLocalDescription(offer);
      const answerResponse = await fetch('https://api.openai.com/v1/realtime/calls', {
        method: 'POST',
        headers: { Authorization: `Bearer ${sessionData.clientSecret}`, 'Content-Type': 'application/sdp' },
        body: offer.sdp
      });
      if (!answerResponse.ok) {
        const errText = await answerResponse.text().catch(() => '');
        const statusCode = answerResponse.status;
        const snippet = errText.slice(0, 240).replace(/\n/g, ' ');
        throw new Error(`OpenAI WebRTC failed (HTTP ${statusCode}): ${snippet || answerResponse.statusText}`);
      }
      const answerSdp = await answerResponse.text();
      await peer.setRemoteDescription({ type: 'answer', sdp: answerSdp });
      setStatus('connected');
      const languageInstruction = language === 'ta' ? 'Speak in Tamil unless the customer asks for English.' : language === 'en' ? 'Speak in English.' : 'Automatically match the customer’s language; Tamil and English are both supported.';
      const fullInstructions = `You are the NEXUS CREATIVE customer and sales voice assistant. ${languageInstruction} Speak naturally and politely. Help with website development, branding/UI/UX, digital marketing/SEO, network infrastructure/security, billing/POS SaaS, cloud/DevOps, and annual maintenance. Ask one question at a time. Never invent prices, commitments, availability, or customer details. Collect a person's name and at least one contact method before creating a lead. Confirm important details aloud before using a CRM tool. Only schedule a follow-up after the user confirms the date and time. Never claim a lead or task was saved until the tool confirms success. If the caller asks for a human, say that the Nexus Creative team will follow up. This is a browser voice session, not a phone call.`;
      const sendGreeting = () => {
        if (channel.readyState === 'open') {
          channel.send(JSON.stringify({ type: 'session.update', session: { instructions: fullInstructions } }));
          channel.send(JSON.stringify({ type: 'response.create', response: { instructions: 'Greet the customer briefly in the selected language and ask how you can help with NEXUS CREATIVE services.' } }));
        }
      };
      if (channel.readyState === 'open') sendGreeting(); else channel.addEventListener('open', sendGreeting, { once: true });
    } catch (err) {
      stopSession();
      setStatus('error');
      setError(err instanceof Error ? err.message : 'Could not start the voice agent.');
    }
  }

  function stopSession() {
    channelRef.current?.close();
    channelRef.current = null;
    peerRef.current?.close();
    peerRef.current = null;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (audioRef.current) audioRef.current.srcObject = null;
    if (statusRef.current !== 'idle') setStatus('idle');
  }

  return (
    <section className="voice-agent-page">
      <div className="voice-agent-hero">
        <div>
          <span className="voice-agent-eyebrow">NEXUS CREATIVE · CRM VOICE WORKSPACE</span>
          <h2>AI Voice Agent</h2>
          <p>Talk naturally in Tamil or English. Capture leads, schedule follow-ups, and save call summaries directly to your CRM.</p>
        </div>
        <div className={`voice-agent-status ${status}`}><span />{status === 'connected' ? 'Connected' : status === 'connecting' ? 'Connecting' : status === 'error' ? 'Needs attention' : 'Ready'}</div>
      </div>

      <div className="voice-agent-grid">
        <div className="voice-agent-card voice-agent-controls">
          <div className="voice-agent-orb"><span>🎙️</span></div>
          <h3>{status === 'connected' ? 'Listening to you' : 'Start a voice conversation'}</h3>
          <p>Use your computer microphone and speakers. Keep this page open while the session is active.</p>
          <label htmlFor="voice-language">Conversation language</label>
          <select id="voice-language" value={language} onChange={(e) => setLanguage(e.target.value as typeof language)} disabled={status === 'connected' || status === 'connecting'}>
            <option value="auto">Tamil + English (automatic)</option>
            <option value="ta">தமிழ் only</option>
            <option value="en">English only</option>
          </select>
          {status === 'connected' ? (
            <button className="voice-stop-button" onClick={stopSession}>End conversation</button>
          ) : (
            <button className="voice-start-button" onClick={startSession} disabled={status === 'connecting'}>{status === 'connecting' ? 'Connecting…' : 'Start voice conversation'}</button>
          )}
          <small>Microphone permission is requested when you start. The browser receives a short-lived session credential; the permanent OpenAI key stays on the backend.</small>
          {error && <div className="voice-agent-error">{error}</div>}
          {lastAction && <div className="voice-agent-action">✓ {lastAction}</div>}
        </div>

        <div className="voice-agent-card voice-agent-transcript">
          <div className="voice-agent-transcript-head"><div><h3>Live conversation</h3><p>Transcript appears here when the voice model returns text.</p></div><button onClick={() => setTranscript([])} disabled={status === 'connected'}>Clear</button></div>
          <div className="voice-agent-lines">
            {!transcript.length && <div className="voice-agent-empty">Your conversation transcript will appear here.</div>}
            {transcript.map((line) => <div className={`voice-line ${line.speaker === 'You' ? 'user' : 'assistant'}`} key={line.id + line.speaker}><div><b>{line.speaker}</b><time>{line.time}</time></div><p>{line.text}</p></div>)}
          </div>
        </div>
      </div>
      <div className="voice-agent-note"><b>CRM actions supported</b><span>Lead creation</span><span>Follow-up scheduling</span><span>Call summary history</span><span>All actions require CRM sign-in.</span></div>
      <audio ref={audioRef} autoPlay playsInline />
    </section>
  );
}
