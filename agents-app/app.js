#!/usr/bin/env node
/**
 * Interactive OpenAI Agents API Runner
 * 
 * Features:
 * - Direct shell execution using curl / HTTP to OpenAI Agents API
 * - Automatic Agent creation from agent_definition.json with ID caching (.agent_id)
 * - Session initialization with environment runtime executor setup
 * - Real-time SSE streaming for text tokens, reasoning, and tool calls
 * - Multi-turn interactive conversation in the active session
 * - Robust error handling for authentication, permissions, and tool failures
 */

const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { spawn } = require('child_process');

const PROJECT_ID = process.env.OPENAI_PROJECT_ID || 'proj_0RoCvvIFZdMaD3ET234hp3Sc';
const BASE_URL = 'https://api.openai.com/v1';
const AGENT_FILE = path.join(__dirname, 'agent_definition.json');
const AGENT_ID_FILE = path.join(__dirname, '.agent_id');

// Read OPENAI_API_KEY from environment or optional .env file
function loadApiKey() {
  if (process.env.OPENAI_API_KEY && process.env.OPENAI_API_KEY.trim()) {
    return process.env.OPENAI_API_KEY.trim();
  }

  // Check current folder .env or parent server/.env
  const candidateEnvPaths = [
    path.join(__dirname, '.env'),
    path.join(__dirname, '..', '.env'),
    path.join(__dirname, '..', 'server', '.env')
  ];

  for (const envPath of candidateEnvPaths) {
    if (fs.existsSync(envPath)) {
      const content = fs.readFileSync(envPath, 'utf8');
      const match = content.match(/^OPENAI_API_KEY\s*=\s*([^\r\n]+)/m);
      if (match) {
        const val = match[1].trim().replace(/^['"]|['"]$/g, '');
        if (val) return val;
      }
    }
  }

  return null;
}

/**
 * Execute a curl command directly and return the stdout as a string
 */
function runCurlSync(args, bodyData = null) {
  return new Promise((resolve, reject) => {
    const curlArgs = ['--silent', '--show-error', '--fail-with-body', ...args];
    const proc = spawn('curl.exe', curlArgs, { stdio: ['pipe', 'pipe', 'pipe'] });

    let stdout = '';
    let stderr = '';

    proc.stdout.on('data', (d) => { stdout += d.toString('utf8'); });
    proc.stderr.on('data', (d) => { stderr += d.toString('utf8'); });

    if (bodyData) {
      proc.stdin.write(bodyData);
    }
    proc.stdin.end();

    proc.on('close', (code) => {
      if (code === 0) {
        resolve(stdout);
      } else {
        reject(new Error(`curl failed with exit code ${code}: ${stderr || stdout}`));
      }
    });

    proc.on('error', (err) => {
      // Fallback if curl.exe is not found under that name
      if (err.code === 'ENOENT') {
        const fallback = spawn('curl', curlArgs, { stdio: ['pipe', 'pipe', 'pipe'] });
        let fbOut = '';
        let fbErr = '';
        fallback.stdout.on('data', (d) => { fbOut += d.toString('utf8'); });
        fallback.stderr.on('data', (d) => { fbErr += d.toString('utf8'); });
        if (bodyData) fallback.stdin.write(bodyData);
        fallback.stdin.end();
        fallback.on('close', (c) => {
          if (c === 0) resolve(fbOut);
          else reject(new Error(`curl failed with code ${c}: ${fbErr || fbOut}`));
        });
        fallback.on('error', reject);
      } else {
        reject(err);
      }
    });
  });
}

/**
 * Spawn a streaming curl command and parse Server-Sent Events (SSE) line-by-line
 */
function streamCurl(url, bodyObject, apiKey, onEvent) {
  return new Promise((resolve, reject) => {
    const bodyJson = JSON.stringify(bodyObject);
    const curlArgs = [
      '--no-buffer',
      '--silent',
      '--show-error',
      '-X', 'POST', url,
      '-H', `Authorization: Bearer ${apiKey}`,
      '-H', 'OpenAI-Beta: agents=v1',
      '-H', `OpenAI-Project: ${PROJECT_ID}`,
      '-H', 'Content-Type: application/json',
      '--data', '@-'
    ];

    let proc;
    try {
      proc = spawn('curl.exe', curlArgs);
    } catch {
      proc = spawn('curl', curlArgs);
    }

    let buffer = '';
    let hasError = false;

    proc.stdin.write(bodyJson);
    proc.stdin.end();

    proc.stdout.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      const lines = buffer.split('\n');
      buffer = lines.pop(); // keep remainder

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line) continue;

        if (line.startsWith('data: ')) {
          const dataStr = line.slice(6).trim();
          if (dataStr === '[DONE]') {
            continue;
          }
          try {
            const parsed = JSON.parse(dataStr);
            onEvent(parsed);
          } catch {
            // raw string event
            onEvent({ type: 'raw', data: dataStr });
          }
        } else if (line.startsWith('{') && line.endsWith('}')) {
          // In case API returned non-SSE JSON error
          try {
            const errObj = JSON.parse(line);
            if (errObj.error) {
              hasError = true;
              reject(new Error(`API Error: ${errObj.error.message || JSON.stringify(errObj.error)}`));
            }
          } catch {
            // ignore
          }
        }
      }
    });

    proc.stderr.on('data', (chunk) => {
      const errStr = chunk.toString('utf8');
      if (errStr.trim()) {
        process.stderr.write(`[curl stderr] ${errStr}\n`);
      }
    });

    proc.on('close', (code) => {
      if (!hasError) {
        if (code === 0) resolve();
        else reject(new Error(`Stream exited with code ${code}`));
      }
    });

    proc.on('error', (err) => {
      reject(err);
    });
  });
}

/**
 * Create or reuse the reusable agent definition
 */
async function getOrCreateAgent(apiKey) {
  // Check if we have a saved agent ID
  if (fs.existsSync(AGENT_ID_FILE)) {
    const cachedId = fs.readFileSync(AGENT_ID_FILE, 'utf8').trim();
    if (cachedId) {
      console.log(`[Agent] Found existing Agent ID: ${cachedId}`);
      return cachedId;
    }
  }

  console.log(`[Agent] Creating reusable agent from ${AGENT_FILE}...`);
  if (!fs.existsSync(AGENT_FILE)) {
    throw new Error(`Missing agent definition file: ${AGENT_FILE}`);
  }

  const payload = fs.readFileSync(AGENT_FILE, 'utf8');

  const stdout = await runCurlSync([
    '-X', 'POST', `${BASE_URL}/agents`,
    '-H', `Authorization: Bearer ${apiKey}`,
    '-H', 'OpenAI-Beta: agents=v1',
    '-H', `OpenAI-Project: ${PROJECT_ID}`,
    '-H', 'Content-Type: application/json',
    '--data', '@-'
  ], payload);

  let result;
  try {
    result = JSON.parse(stdout);
  } catch (err) {
    throw new Error(`Invalid response creating agent: ${stdout}`);
  }

  if (result.error) {
    throw new Error(`Failed to create agent: ${result.error.message || JSON.stringify(result.error)}`);
  }

  const agentId = result.id;
  if (!agentId) {
    throw new Error(`No agent ID in response: ${stdout}`);
  }

  fs.writeFileSync(AGENT_ID_FILE, agentId, 'utf8');
  console.log(`[Agent] Created successfully! ID: ${agentId}`);
  return agentId;
}

/**
 * Event handler for real-time streaming output
 */
function handleStreamEvent(event, state) {
  // 1. Session created / updated
  if (event.type === 'session.created' || event.session) {
    const sess = event.session || event;
    if (sess.id && !state.sessionId) {
      state.sessionId = sess.id;
      console.log(`\n[Session] Active Session ID: ${state.sessionId}`);
      console.log('--------------------------------------------------\n');
    }
  }

  // 2. Text / Response streaming deltas
  if (event.type === 'response.text.delta' || event.type === 'item.delta' || event.delta) {
    const delta = event.delta?.text || event.delta?.value || (typeof event.delta === 'string' ? event.delta : '');
    if (delta) {
      process.stdout.write(delta);
      state.lastResponse += delta;
    }
  }

  // 3. Reasoning summary / tokens
  if (event.type === 'response.reasoning.delta' || event.type === 'reasoning.delta') {
    const text = event.delta?.text || event.delta || '';
    if (text) {
      process.stdout.write(`\x1b[90m${text}\x1b[0m`);
    }
  }

  // 4. Tool calls (e.g. web search or function execution)
  if (event.type === 'response.tool_call.created' || event.type === 'tool_call.created') {
    const tool = event.tool_call || event;
    console.log(`\n\x1b[36m[Tool Call]\x1b[0m ${tool.type || 'tool'} initiated (${tool.name || tool.id || ''})`);
  }

  if (event.type === 'response.tool_call.delta') {
    if (event.delta?.args) {
      process.stdout.write(`\x1b[36m${event.delta.args}\x1b[0m`);
    }
  }

  if (event.type === 'response.tool_call.completed' || event.type === 'tool_call.output') {
    console.log(`\n\x1b[32m[Tool Result]\x1b[0m Tool execution finished.`);
  }

  // 5. Turn completed
  if (event.type === 'turn.completed' || event.type === 'response.completed') {
    console.log('\n\n\x1b[32m[Turn Complete]\x1b[0m');
  }

  // 6. Errors reported inside stream
  if (event.type === 'error' || event.error) {
    const msg = event.error?.message || JSON.stringify(event.error || event);
    console.error(`\n\x1b[31m[Stream Error]\x1b[0m ${msg}`);
  }
}

/**
 * Main application loop
 */
async function main() {
  console.log('==================================================');
  console.log('  OpenAI Agents API - Interactive Runner');
  console.log(`  Project: ${PROJECT_ID}`);
  console.log('==================================================');

  const apiKey = loadApiKey();
  if (!apiKey) {
    console.error('\n\x1b[31mError: OPENAI_API_KEY is not set.\x1b[0m');
    console.error('Please set it in your environment:');
    console.error('  Windows PowerShell: $env:OPENAI_API_KEY="sk-..."');
    console.error('  Windows CMD:        set OPENAI_API_KEY=sk-...');
    console.error('  Linux/macOS:        export OPENAI_API_KEY="sk-..."');
    console.error('Or add OPENAI_API_KEY=sk-... into an agents-app/.env file.');
    process.exit(1);
  }

  let agentId;
  try {
    agentId = await getOrCreateAgent(apiKey);
  } catch (err) {
    console.error(`\n\x1b[31m[Agent Setup Failed]\x1b[0m ${err.message}`);
    process.exit(1);
  }

  const defaultPrompt = "Help me prepare a system prompt for setting up OpenAI Realtime with Indian SIP trunking.";
  console.log(`\n[Environment] Runtime: Supported text & tool executor (type: 'none')`);
  console.log(`[Initial Task] "${defaultPrompt}"`);
  console.log('\nStarting streaming session...\n');

  const state = {
    sessionId: null,
    lastResponse: ''
  };

  try {
    // 1. Start Session with initial user input and stream output
    await streamCurl(
      `${BASE_URL}/agents/sessions`,
      {
        agent_id: agentId,
        environment: {
          type: 'none'
        },
        input: defaultPrompt,
        stream: true
      },
      apiKey,
      (ev) => handleStreamEvent(ev, state)
    );
  } catch (err) {
    console.error(`\n\x1b[31m[Session Failed]\x1b[0m ${err.message}`);
    console.log('\nTip: If you encounter model or permission issues, verify your key has api.agents.write/read permissions.');
  }

  // 2. Interactive multi-turn loop
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
  });

  const promptUser = () => {
    rl.question('\n\x1b[33mUser > \x1b[0m', async (input) => {
      const trimmed = input.trim();
      if (!trimmed || trimmed.toLowerCase() === 'exit' || trimmed.toLowerCase() === 'quit') {
        console.log('Exiting agent session. Goodbye!');
        rl.close();
        process.exit(0);
      }

      console.log('\n\x1b[34mAgent thinking...\x1b[0m\n');
      state.lastResponse = '';

      try {
        const targetUrl = state.sessionId
          ? `${BASE_URL}/agents/sessions/${state.sessionId}/events`
          : `${BASE_URL}/agents/sessions`;

        const payload = state.sessionId
          ? { input: trimmed, stream: true }
          : { agent_id: agentId, environment: { type: 'none' }, input: trimmed, stream: true };

        await streamCurl(targetUrl, payload, apiKey, (ev) => handleStreamEvent(ev, state));
      } catch (err) {
        console.error(`\x1b[31m[Error]\x1b[0m ${err.message}`);
      }

      promptUser();
    });
  };

  promptUser();
}

main().catch((err) => {
  console.error('[Fatal Error]', err);
  process.exit(1);
});
