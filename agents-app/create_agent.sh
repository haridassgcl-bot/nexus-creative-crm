#!/usr/bin/env bash
# Create reusable agent definition using OpenAI Agents API with curl
set -euo pipefail

if [ -z "${OPENAI_API_KEY:-}" ]; then
  echo "Error: OPENAI_API_KEY is not set. Please export OPENAI_API_KEY='sk-...'" >&2
  exit 1
fi

PROJECT_ID="proj_0RoCvvIFZdMaD3ET234hp3Sc"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
JSON_PAYLOAD="${SCRIPT_DIR}/agent_definition.json"

echo "Creating agent in project: ${PROJECT_ID}..."

RESPONSE=$(curl --silent --show-error --fail-with-body \
  -X POST "https://api.openai.com/v1/agents" \
  -H "Authorization: Bearer ${OPENAI_API_KEY}" \
  -H "OpenAI-Beta: agents=v1" \
  -H "OpenAI-Project: ${PROJECT_ID}" \
  -H "Content-Type: application/json" \
  --data @"${JSON_PAYLOAD}")

echo "Response from OpenAI Agents API:"
echo "${RESPONSE}"

AGENT_ID=$(echo "${RESPONSE}" | grep -o '"id": *"[^"]*"' | head -n 1 | cut -d'"' -f4 || true)
if [ -n "${AGENT_ID}" ]; then
  echo ""
  echo "Successfully created Agent ID: ${AGENT_ID}"
  echo "${AGENT_ID}" > "${SCRIPT_DIR}/.agent_id"
  echo "Saved Agent ID to ${SCRIPT_DIR}/.agent_id"
fi
