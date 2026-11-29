#!/usr/bin/env bash
# Start and stream a session with the OpenAI Agents API using curl directly
set -euo pipefail

if [ -z "${OPENAI_API_KEY:-}" ]; then
  echo "Error: OPENAI_API_KEY is not set. Please export OPENAI_API_KEY='sk-...'" >&2
  exit 1
fi

PROJECT_ID="proj_0RoCvvIFZdMaD3ET234hp3Sc"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

AGENT_ID="${1:-}"
if [ -z "${AGENT_ID}" ]; then
  if [ -f "${SCRIPT_DIR}/.agent_id" ]; then
    AGENT_ID=$(cat "${SCRIPT_DIR}/.agent_id" | tr -d '\r\n')
  else
    echo "Usage: $0 <AGENT_ID> [INITIAL_PROMPT]" >&2
    echo "Or run ./create_agent.sh first to generate .agent_id" >&2
    exit 1
  fi
fi

INITIAL_PROMPT="${2:-Help me prepare a system prompt for setting up OpenAI Realtime with Indian SIP trunking.}"

echo "Starting session for Agent: ${AGENT_ID}"
echo "OpenAI Project: ${PROJECT_ID}"
echo "Environment: type=none (direct text & web search tool executor)"
echo "Initial prompt: ${INITIAL_PROMPT}"
echo "--------------------------------------------------------"

curl --no-buffer --silent --show-error --fail-with-body \
  -X POST "https://api.openai.com/v1/agents/sessions" \
  -H "Authorization: Bearer ${OPENAI_API_KEY}" \
  -H "OpenAI-Beta: agents=v1" \
  -H "OpenAI-Project: ${PROJECT_ID}" \
  -H "Content-Type: application/json" \
  -d "{
    \"agent_id\": \"${AGENT_ID}\",
    \"environment\": {
      \"type\": \"none\"
    },
    \"input\": \"${INITIAL_PROMPT}\",
    \"stream\": true
  }"
