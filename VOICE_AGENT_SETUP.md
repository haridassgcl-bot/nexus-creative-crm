# NEXUS CREATIVE CRM — AI Voice Agent

## What this adds

- An authenticated floating Voice Agent launcher inside the existing CRM.
- Tamil, English, and automatic language matching.
- Browser microphone/speaker conversations using OpenAI Realtime over WebRTC.
- CRM actions for creating leads, scheduling follow-up tasks, and saving call summaries.
- Short-lived Realtime client credentials created by the backend. The permanent OpenAI API key is never sent to the browser.

## Render environment variables

Add these to the existing `nexus-creative-crm` Render web service:

- `OPENAI_API_KEY` — a server-side OpenAI API key with Realtime API access.
- `OPENAI_REALTIME_MODEL` — optional; defaults to `gpt-realtime-2.1`.
- `OPENAI_REALTIME_VOICE` — optional; defaults to `marin`.

Do not put `OPENAI_API_KEY` in Vercel or any `VITE_` variable.

## Browser requirements

- Use the CRM over HTTPS.
- Allow microphone access when prompted.
- Use a browser with WebRTC and `getUserMedia` support.

## Important scope notes

This first integration is a browser-based CRM voice workspace. It does not yet place outbound PSTN calls, answer inbound SIP calls, or provide a public website widget. Those require a telephony/SIP provider and a separate signed webhook/sideband integration.

Call summaries are saved as completed `CALL` tasks and, when linked to a lead, are also added to the lead notes. No audio recording is stored by this feature.

## Security

- The Realtime session endpoint and CRM action endpoint require the existing CRM JWT.
- The browser receives only a short-lived Realtime client secret.
- CRM writes are validated on the backend and attributed to the signed-in CRM user.
