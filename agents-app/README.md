# OpenAI Agents API - Runnable Application & Direct curl Integration

A runnable application in this project that defines, starts, and interacts with durable sessions using the **OpenAI Agents API**.

- **Project ID**: `proj_0RoCvvIFZdMaD3ET234hp3Sc`
- **Agent Name**: `New agent`
- **Model**: `gpt-4.1-mini-2025-04-14`
- **Beta Header**: `OpenAI-Beta: agents=v1`
- **Documentation**: [OpenAI Agents API Overview](https://developers.openai.com/api/docs/guides/agents-api/overview)

---

## 1. Directory Structure

```text
agents-app/
├── agent_definition.json   # Reusable Agent configuration
├── create_agent.sh         # Shell script creating agent via curl (Linux/macOS)
├── create_agent.ps1        # PowerShell script creating agent via curl (Windows)
├── start_session.sh        # Shell script streaming session via curl (Linux/macOS)
├── start_session.ps1       # PowerShell script streaming session via curl (Windows)
├── app.js                  # Interactive runnable Node.js application
├── package.json            # Scripts and metadata
├── .env.example            # Environment variables template
└── README.md               # Setup and execution guide
```

---

## 2. Configuration & Environment Setup

### Environment Runtime & Executor
The agent definition uses the `web_search` tool (`mode: live`, `context_size: medium`).

For this configuration, the recommended and supported runtime environment is:
```json
"environment": {
  "type": "none"
}
```
- **Why `type: "none"`?**
  The agent performs language generation and real-time live web searches without requiring an isolated bash/Linux container. Choosing `type: "none"` eliminates container startup latency and compute costs while fully supporting all text and web search tool events.
- **If you later add code interpreter / container tasks:**
  Change `environment` to:
  ```json
  "environment": {
    "type": "openai_hosted",
    "container_size": "small"
  }
  ```

### API Key Requirements
Ensure your API Key has the following scopes enabled in your OpenAI project settings (`proj_0RoCvvIFZdMaD3ET234hp3Sc`):
- `api.agents.read`
- `api.agents.write`
- `api.responses.write`

---

## 3. Quick Start (Interactive Application)

### Step 1: Set Your OpenAI API Key
#### Windows PowerShell:
```powershell
$env:OPENAI_API_KEY = "sk-proj-..."
```

#### Windows CMD:
```cmd
set OPENAI_API_KEY=sk-proj-...
```

#### Linux / macOS:
```bash
export OPENAI_API_KEY="sk-proj-..."
```

*(Alternatively, create `agents-app/.env` with `OPENAI_API_KEY=sk-...`)*

### Step 2: Run the Application
Navigate to the directory and run:

```bash
cd agents-app
node app.js
```

What the application does automatically:
1. Checks for `.agent_id` or creates the reusable agent via `POST /v1/agents` using `agent_definition.json`.
2. Starts an agent session via `POST /v1/agents/sessions` with `stream: true`.
3. Streams the initial response tokens, reasoning steps, and tool calls in real time.
4. Opens an interactive `User >` prompt for continuous multi-turn interaction in the same session.

---

## 4. Direct curl Shell Commands

If you prefer to run raw shell commands directly with `curl`:

### A. Create the Reusable Agent (`POST /v1/agents`)

#### Linux / macOS (Bash):
```bash
chmod +x create_agent.sh start_session.sh
./create_agent.sh
```

Or raw `curl`:
```bash
curl -sS -X POST "https://api.openai.com/v1/agents" \
  -H "Authorization: Bearer $OPENAI_API_KEY" \
  -H "OpenAI-Beta: agents=v1" \
  -H "OpenAI-Project: proj_0RoCvvIFZdMaD3ET234hp3Sc" \
  -H "Content-Type: application/json" \
  --data @agent_definition.json
```

#### Windows (PowerShell):
```powershell
.\create_agent.ps1
```

Or raw `curl.exe`:
```powershell
curl.exe -sS -X POST "https://api.openai.com/v1/agents" `
  -H "Authorization: Bearer $env:OPENAI_API_KEY" `
  -H "OpenAI-Beta: agents=v1" `
  -H "OpenAI-Project: proj_0RoCvvIFZdMaD3ET234hp3Sc" `
  -H "Content-Type: application/json" `
  --data "@agent_definition.json"
```

Save the returned `"id"` (e.g., `agent_12345...`) into `.agent_id`.

---

### B. Start and Stream a Session (`POST /v1/agents/sessions`)

#### Linux / macOS (Bash):
```bash
./start_session.sh "agent_YOUR_AGENT_ID" "Generate the system prompt for Indian SIP trunking"
```

Or raw `curl`:
```bash
curl --no-buffer -sS -X POST "https://api.openai.com/v1/agents/sessions" \
  -H "Authorization: Bearer $OPENAI_API_KEY" \
  -H "OpenAI-Beta: agents=v1" \
  -H "OpenAI-Project: proj_0RoCvvIFZdMaD3ET234hp3Sc" \
  -H "Content-Type: application/json" \
  -d '{
    "agent_id": "YOUR_AGENT_ID",
    "environment": {
      "type": "none"
    },
    "input": "Help me prepare a system prompt for setting up OpenAI Realtime with Indian SIP trunking.",
    "stream": true
  }'
```

#### Windows (PowerShell):
```powershell
.\start_session.ps1 -AgentId "YOUR_AGENT_ID" -Prompt "Generate the SIP trunking prompt"
```

---

### C. Follow-up Messages in an Active Session (`POST /v1/agents/sessions/{session_id}/events`)

To post follow-up user turns to an existing session:

```bash
SESSION_ID="sess_YOUR_SESSION_ID"

curl --no-buffer -sS -X POST "https://api.openai.com/v1/agents/sessions/$SESSION_ID/events" \
  -H "Authorization: Bearer $OPENAI_API_KEY" \
  -H "OpenAI-Beta: agents=v1" \
  -H "OpenAI-Project: proj_0RoCvvIFZdMaD3ET234hp3Sc" \
  -H "Content-Type: application/json" \
  -d '{
    "input": "Can you also add details on latency and UDP vs TLS ports for Twilio?",
    "stream": true
  }'
```

---

## 5. Error Handling & Troubleshooting

| Symptom / Error | Cause | Resolution |
|-----------------|-------|------------|
| `HTTP 401 Unauthorized` | Missing or invalid `OPENAI_API_KEY` | Ensure key is exported and starts with `sk-proj-...` or `sk-...` |
| `HTTP 403 Forbidden` / Permission denied | API Key lacks Agents beta scope | Enable `api.agents.read` and `api.agents.write` in project `proj_0RoCvvIFZdMaD3ET234hp3Sc` |
| `HTTP 400 Missing header` | `OpenAI-Beta: agents=v1` omitted | Always supply `-H "OpenAI-Beta: agents=v1"` on all Agents API endpoints |
| Model not found | `gpt-4.1-mini-2025-04-14` access restricted | If your project does not yet have access to this preview model snapshot, update `"model": "gpt-4o"` or `"gpt-4o-mini"` in `agent_definition.json` |
