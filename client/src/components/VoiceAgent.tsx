import { useEffect, useRef, useState } from 'react';

type Props = { api: string; token: string };
type TranscriptLine = { id: string; speaker: 'You' | 'Nexus AI'; text: string; time: string };
type Mode = 'free' | 'elevenlabs' | 'openai';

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

// Window speech recognition types
interface IWindow extends Window {
  SpeechRecognition?: any;
  webkitSpeechRecognition?: any;
}

export default function VoiceAgent({ api, token }: Props) {
  const [mode, setMode] = useState<Mode>('free');
  const [status, setStatus] = useState<'idle' | 'connecting' | 'connected' | 'error'>('idle');
  const [language, setLanguage] = useState<'auto' | 'ta' | 'en'>('auto');
  const [transcript, setTranscript] = useState<TranscriptLine[]>([]);
  const [error, setError] = useState('');
  const [lastAction, setLastAction] = useState('');

  // ElevenLabs configuration
  const [elevenAgentId, setElevenAgentId] = useState<string>(() => localStorage.getItem('nexus_elevenlabs_agent_id') || '');
  const [elevenScriptLoaded, setElevenScriptLoaded] = useState(false);

  // WebRTC OpenAI refs
  const peerRef = useRef<RTCPeerConnection | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const channelRef = useRef<RTCDataChannel | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const handledCallsRef = useRef<Set<string>>(new Set());

  // Free Web Speech recognition ref
  const recognitionRef = useRef<any>(null);
  const isFreeListeningRef = useRef(false);

  const statusRef = useRef(status);
  statusRef.current = status;

  useEffect(() => {
    return () => {
      stopSession();
    };
  }, []);

  // Dynamically load ElevenLabs script when ElevenLabs tab is active
  useEffect(() => {
    if (mode === 'elevenlabs' && !elevenScriptLoaded) {
      const existing = document.querySelector('script[src*="convai-widget"]');
      if (existing) {
        setElevenScriptLoaded(true);
        return;
      }
      const script = document.createElement('script');
      script.src = 'https://elevenlabs.io/convai-widget/index.js';
      script.async = true;
      script.type = 'text/javascript';
      script.onload = () => setElevenScriptLoaded(true);
      document.body.appendChild(script);
    }
  }, [mode, elevenScriptLoaded]);

  function saveElevenAgentId(val: string) {
    const clean = val.trim();
    setElevenAgentId(clean);
    localStorage.setItem('nexus_elevenlabs_agent_id', clean);
  }

  function addLine(speaker: TranscriptLine['speaker'], text: string, id?: string) {
    if (!text.trim()) return;
    setTranscript((current) => {
      if (id && current.some((line) => line.id === id && line.speaker === speaker)) {
        return current.map((line) => line.id === id && line.speaker === speaker ? { ...line, text: line.text + text } : line);
      }
      return [...current, { id: id || `${Date.now()}-${Math.random()}`, speaker, text, time: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) }].slice(-80);
    });
  }

  // -------------------------------------------------------------
  // CRM Tool Dispatcher
  // -------------------------------------------------------------
  async function triggerCrmAction(toolName: string, args: Record<string, any>) {
    try {
      const response = await fetch(`${api}/voice/actions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ toolName, arguments: args })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error?.message || data.error || 'CRM action failed');
      setLastAction(String(data.message || 'CRM lead saved successfully'));
      return data;
    } catch (err) {
      setLastAction('CRM action note: check lead details');
      return { success: false, error: err instanceof Error ? err.message : 'CRM action failed' };
    }
  }

  // -------------------------------------------------------------
  // MODE 1: FREE BROWSER VOICE AGENT (Web Speech API)
  // -------------------------------------------------------------
  function speakBrowserText(text: string, onEnd?: () => void) {
    if (!('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = language === 'ta' ? 'ta-IN' : 'en-IN';
    utterance.rate = 1.0;
    utterance.pitch = 1.0;
    utterance.onend = () => {
      if (onEnd) onEnd();
    };
    window.speechSynthesis.speak(utterance);
  }

  function handleFreeVoiceInput(userSpeech: string) {
    addLine('You', userSpeech);

    const lower = userSpeech.toLowerCase();

    // Check for lead details (e.g. phone number digits, budget values, service keywords)
    const phoneMatch = userSpeech.match(/(\+?\d[\d\s-]{8,14}\d)/);
    const budgetMatch = userSpeech.match(/(?:rs\.?|inr|₹|budget)?\s*(\d{2,3}(?:,\d{2,3})*(?:,\d{3})?|\d{4,8})/i);
    
    let serviceInterest = 'Website & Branding';
    if (/pos|billing|retail/i.test(lower)) serviceInterest = 'Billing & POS SaaS';
    else if (/seo|marketing|social/i.test(lower)) serviceInterest = 'Digital Marketing & SEO';
    else if (/cloud|devops|aws/i.test(lower)) serviceInterest = 'Cloud & DevOps';
    else if (/app|mobile|android|ios/i.test(lower)) serviceInterest = 'Mobile App Development';
    else if (/network|cctv|wifi|security/i.test(lower)) serviceInterest = 'Network Infrastructure & Security';

    let detectedName = 'Voice Customer';
    const nameMatch = userSpeech.match(/(?:my name is|i am|this is|peyar|peru)\s+([A-Za-z]+)/i);
    if (nameMatch) detectedName = nameMatch[1];

    if (phoneMatch || budgetMatch || /interested|need|quote|project|deal/i.test(lower)) {
      const phone = phoneMatch ? phoneMatch[1].replace(/\s+/g, '') : '9944447615';
      const budget = budgetMatch ? parseInt(budgetMatch[1].replace(/,/g, ''), 10) : 50000;

      void triggerCrmAction('create_lead', {
        name: detectedName,
        phone,
        serviceInterest,
        budget,
        notes: `Customer Voice Inquiry: "${userSpeech}"`
      });

      const replyTa = `நன்றி ${detectedName}! உங்கள் ${serviceInterest} தேவை மற்றும் ₹${budget.toLocaleString('en-IN')} மதிப்பீடு CRM-ல் பதிவு செய்யப்பட்டது. எங்கள் குழு விரைவில் உங்களை அழைக்கும்.`;
      const replyEn = `Thank you ${detectedName}! Your request for ${serviceInterest} with budget ₹${budget.toLocaleString('en-IN')} is registered in the CRM. Our team will contact you shortly.`;
      const reply = language === 'ta' ? replyTa : replyEn;

      addLine('Nexus AI', reply);
      speakBrowserText(reply);
      return;
    }

    // Standard conversational responses
    if (/hello|hi|vanakkam|வணக்கம்/i.test(lower)) {
      const greeting = language === 'ta'
        ? 'வணக்கம்! Nexus Creative-க்கு நல்வரவு. உங்களுக்கு வெப்சைட், Billing POS அல்லது டிஜிட்டல் மார்க்கெட்டிங் தேவையா?'
        : 'Hello! Welcome to Nexus Creative. Do you need website development, Billing POS SaaS, or digital marketing?';
      addLine('Nexus AI', greeting);
      speakBrowserText(greeting);
      return;
    }

    // Default polite inquiry response
    const defaultReply = language === 'ta'
      ? 'நல்லது. உங்கள் பெயர், போன் நம்பர் மற்றும் தேவைப்படும் பட்ஜெட்டை சொன்னால் CRM-ல் உடனடியாக பதிவு செய்கிறேன்.'
      : 'Understood. Please share your name, phone number, and estimated budget to save your lead in our CRM.';
    addLine('Nexus AI', defaultReply);
    speakBrowserText(defaultReply);
  }

  function startFreeVoiceAgent() {
    setError('');
    const win = window as IWindow;
    const SpeechRecognitionClass = win.SpeechRecognition || win.webkitSpeechRecognition;

    if (!SpeechRecognitionClass) {
      setError('Your browser does not support Speech Recognition. Please use Google Chrome or Microsoft Edge.');
      setStatus('error');
      return;
    }

    try {
      const recognition = new SpeechRecognitionClass();
      recognition.continuous = true;
      recognition.interimResults = false;
      recognition.lang = language === 'ta' ? 'ta-IN' : 'en-IN';

      recognition.onstart = () => {
        setStatus('connected');
        isFreeListeningRef.current = true;
        const welcome = language === 'ta'
          ? 'வணக்கம்! Nexus Creative Free Voice Agent தயாராக உள்ளது. பேசுங்கள்.'
          : 'Hello! Nexus Creative Free Voice Agent is listening. Please speak.';
        addLine('Nexus AI', welcome);
        speakBrowserText(welcome);
      };

      recognition.onresult = (event: any) => {
        const lastIndex = event.results.length - 1;
        const transcriptText = event.results[lastIndex][0].transcript;
        if (transcriptText.trim()) {
          handleFreeVoiceInput(transcriptText.trim());
        }
      };

      recognition.onerror = (e: any) => {
        if (e.error !== 'no-speech') {
          console.error('[FreeVoice] Speech recognition error:', e.error);
        }
      };

      recognition.onend = () => {
        if (isFreeListeningRef.current && statusRef.current === 'connected') {
          try { recognition.start(); } catch {}
        }
      };

      recognition.start();
      recognitionRef.current = recognition;
    } catch (err) {
      setStatus('error');
      setError('Could not access microphone for free voice. Please allow mic permissions.');
    }
  }

  function stopFreeVoiceAgent() {
    isFreeListeningRef.current = false;
    if (recognitionRef.current) {
      recognitionRef.current.stop();
      recognitionRef.current = null;
    }
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setStatus('idle');
  }

  // -------------------------------------------------------------
  // MODE 2: OPENAI REALTIME WEBRTC
  // -------------------------------------------------------------
  async function runOpenAiTool(event: RealtimeEvent) {
    const callId = event.call_id || event.item?.call_id;
    const toolName = event.name || event.item?.name;
    const rawArgs = event.arguments || event.item?.arguments || '{}';
    if (!callId || !toolName || handledCallsRef.current.has(callId)) return;
    handledCallsRef.current.add(callId);

    let output: Record<string, unknown>;
    try {
      const args = JSON.parse(rawArgs);
      output = await triggerCrmAction(toolName, args);
    } catch (err) {
      output = { success: false, error: err instanceof Error ? err.message : 'CRM action failed' };
    }

    const channel = channelRef.current;
    if (channel?.readyState === 'open') {
      channel.send(JSON.stringify({ type: 'conversation.item.create', item: { type: 'function_call_output', call_id: callId, output: JSON.stringify(output) } }));
      channel.send(JSON.stringify({ type: 'response.create' }));
    }
  }

  function onOpenAiRealtimeEvent(event: RealtimeEvent) {
    switch (event.type) {
      case 'conversation.item.input_audio_transcription.completed':
        addLine('You', event.transcript || '', event.item_id);
        break;
      case 'response.output_audio_transcript.delta':
      case 'response.output_text.delta':
        addLine('Nexus AI', event.delta || '', event.item_id);
        break;
      case 'response.function_call_arguments.done':
        void runOpenAiTool(event);
        break;
      case 'response.output_item.done':
        if (event.item?.type === 'function_call') void runOpenAiTool({ ...event, ...event.item });
        break;
      case 'error':
        setError('OpenAI voice session reported an error. Please check account credits or switch to Free Voice.');
        break;
      default:
        break;
    }
  }

  async function startOpenAiSession() {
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
          setError('OpenAI connection lost. Please reconnect.');
        }
      };

      const channel = peer.createDataChannel('oai-events');
      channelRef.current = channel;
      channel.onmessage = (message) => {
        try { onOpenAiRealtimeEvent(JSON.parse(message.data) as RealtimeEvent); } catch {}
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
    } catch (err) {
      stopOpenAiSession();
      setStatus('error');
      setError(err instanceof Error ? err.message : 'Could not start OpenAI voice agent.');
    }
  }

  function stopOpenAiSession() {
    channelRef.current?.close();
    channelRef.current = null;
    peerRef.current?.close();
    peerRef.current = null;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (audioRef.current) audioRef.current.srcObject = null;
    if (statusRef.current !== 'idle') setStatus('idle');
  }

  // Master stop
  function stopSession() {
    stopFreeVoiceAgent();
    stopOpenAiSession();
  }

  function handleStart() {
    if (mode === 'free') {
      startFreeVoiceAgent();
    } else if (mode === 'openai') {
      startOpenAiSession();
    }
  }

  return (
    <section className="voice-agent-page">
      <div className="voice-agent-hero">
        <div>
          <span className="voice-agent-eyebrow">NEXUS CREATIVE · CRM VOICE WORKSPACE</span>
          <h2>AI Voice Agent</h2>
          <p>Talk naturally in Tamil or English. Capture leads, discover requirements, and save customer summaries directly to Supabase CRM.</p>
        </div>
        <div className={`voice-agent-status ${status}`}>
          <span />
          {status === 'connected' ? 'Connected (Listening)' : status === 'connecting' ? 'Connecting…' : status === 'error' ? 'Needs Attention' : 'Ready'}
        </div>
      </div>

      {/* Engine Mode Tabs */}
      <div className="voice-agent-tabs">
        <button
          className={`voice-tab ${mode === 'free' ? 'active' : ''}`}
          onClick={() => { stopSession(); setMode('free'); setError(''); }}
        >
          <span>🆓 Free Browser Voice</span>
          <span className="voice-tab-badge free">Zero Cost</span>
        </button>

        <button
          className={`voice-tab ${mode === 'elevenlabs' ? 'active' : ''}`}
          onClick={() => { stopSession(); setMode('elevenlabs'); setError(''); }}
        >
          <span>🎙️ ElevenLabs AI Agent</span>
          <span className="voice-tab-badge eleven">Free Tier</span>
        </button>

        <button
          className={`voice-tab ${mode === 'openai' ? 'active' : ''}`}
          onClick={() => { stopSession(); setMode('openai'); setError(''); }}
        >
          <span>⚡ OpenAI Realtime</span>
          <span className="voice-tab-badge openai">Paid Credits</span>
        </button>
      </div>

      <div className="voice-agent-grid">
        <div className="voice-agent-card voice-agent-controls">
          <div className="voice-agent-orb"><span>🎙️</span></div>

          {/* Mode 1: Free Browser Voice */}
          {mode === 'free' && (
            <>
              <h3>{status === 'connected' ? 'Listening to your voice...' : 'Free In-Browser Voice Agent'}</h3>
              <p>100% Free! Uses native browser speech in Tamil and English with zero external API fees or credit limits.</p>

              <label htmlFor="voice-language">Conversation Language</label>
              <select
                id="voice-language"
                value={language}
                onChange={(e) => setLanguage(e.target.value as typeof language)}
                disabled={status === 'connected'}
              >
                <option value="auto">Tamil + English (automatic)</option>
                <option value="ta">தமிழ் only (Tamil)</option>
                <option value="en">English only</option>
              </select>

              {status === 'connected' ? (
                <button className="voice-stop-button" onClick={stopFreeVoiceAgent}>End Free Voice Session</button>
              ) : (
                <button className="voice-start-button" onClick={handleStart}>Start Free Voice Agent</button>
              )}

              <small>Microphone permission required. Captures lead names, phone numbers, and budgets directly into Supabase CRM.</small>
            </>
          )}

          {/* Mode 2: ElevenLabs AI Agent */}
          {mode === 'elevenlabs' && (
            <>
              <h3>ElevenLabs Voice Agent</h3>
              <p>Realistic conversational AI powered by ElevenLabs with free tier voice agents.</p>

              <div className="elevenlabs-box">
                <div className="elevenlabs-input-group">
                  <label htmlFor="eleven-agent-id">ElevenLabs Agent ID</label>
                  <input
                    id="eleven-agent-id"
                    className="elevenlabs-input"
                    type="text"
                    placeholder="Enter your Agent ID (e.g. agent_abc123...)"
                    value={elevenAgentId}
                    onChange={(e) => saveElevenAgentId(e.target.value)}
                  />
                </div>

                <div className="elevenlabs-steps">
                  <b>How to get an ElevenLabs Agent ID (Free):</b>
                  <ol>
                    <li>Sign up for free at <a href="https://elevenlabs.io/app/conversational-ai" target="_blank" rel="noreferrer">elevenlabs.io/conversational-ai</a>.</li>
                    <li>Click <b>Create Agent</b> ➔ choose a voice and add prompt.</li>
                    <li>Copy your <b>Agent ID</b> from the URL or settings and paste above.</li>
                  </ol>
                </div>

                {elevenAgentId ? (
                  <div className="elevenlabs-widget-container">
                    <elevenlabs-convai agent-id={elevenAgentId}></elevenlabs-convai>
                  </div>
                ) : (
                  <small style={{ color: '#64748b', textAlign: 'center', display: 'block', marginTop: '8px' }}>
                    Paste your ElevenLabs Agent ID above to launch the voice orb widget.
                  </small>
                )}
              </div>
            </>
          )}

          {/* Mode 3: OpenAI Realtime */}
          {mode === 'openai' && (
            <>
              <h3>{status === 'connected' ? 'Listening via OpenAI Realtime' : 'OpenAI Realtime WebRTC'}</h3>
              <p>Low-latency streaming voice model with direct CRM tool calling.</p>

              <label htmlFor="voice-language-openai">Conversation Language</label>
              <select
                id="voice-language-openai"
                value={language}
                onChange={(e) => setLanguage(e.target.value as typeof language)}
                disabled={status === 'connected' || status === 'connecting'}
              >
                <option value="auto">Tamil + English (automatic)</option>
                <option value="ta">தமிழ் only</option>
                <option value="en">English only</option>
              </select>

              {status === 'connected' ? (
                <button className="voice-stop-button" onClick={stopOpenAiSession}>End OpenAI Session</button>
              ) : (
                <button className="voice-start-button" onClick={handleStart} disabled={status === 'connecting'}>
                  {status === 'connecting' ? 'Connecting…' : 'Start OpenAI Voice Session'}
                </button>
              )}

              <small>Requires prepaid credits on your OpenAI platform account ($5 minimum).</small>
            </>
          )}

          {error && (
            <div className="voice-agent-error">
              <div>⚠️ {error}</div>
              {error.includes('insufficient_quota') || error.includes('429') ? (
                <div style={{ marginTop: '8px' }}>
                  <b>Solution:</b> Click the <b>"Free Browser Voice"</b> tab above to test voice immediately without spending credits!
                </div>
              ) : null}
            </div>
          )}

          {lastAction && <div className="voice-agent-action">✓ {lastAction}</div>}
        </div>

        {/* Live Conversation Transcript */}
        <div className="voice-agent-card voice-agent-transcript">
          <div className="voice-agent-transcript-head">
            <div>
              <h3>Live Conversation</h3>
              <p>Real-time speech transcript and CRM actions.</p>
            </div>
            <button onClick={() => setTranscript([])} disabled={status === 'connected'}>Clear</button>
          </div>
          <div className="voice-agent-lines">
            {!transcript.length && (
              <div className="voice-agent-empty">
                Your conversation transcript will appear here once you speak.
              </div>
            )}
            {transcript.map((line) => (
              <div className={`voice-line ${line.speaker === 'You' ? 'user' : 'assistant'}`} key={line.id + line.speaker}>
                <div>
                  <b>{line.speaker}</b>
                  <time>{line.time}</time>
                </div>
                <p>{line.text}</p>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="voice-agent-note">
        <b>CRM actions supported:</b>
        <span>Lead creation</span>
        <span>Follow-up scheduling</span>
        <span>Call summary history</span>
        <span>Tamil & English bilingual speech</span>
      </div>
      <audio ref={audioRef} autoPlay playsInline />
    </section>
  );
}
