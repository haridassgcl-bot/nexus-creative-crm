# PowerShell script to start and stream an agent session with curl.exe
param (
    [string]$AgentId,
    [string]$Prompt = "Help me prepare a system prompt for setting up OpenAI Realtime with Indian SIP trunking.",
    [string]$ApiKey = $env:OPENAI_API_KEY,
    [string]$ProjectId = "proj_0RoCvvIFZdMaD3ET234hp3Sc",
    [string]$EnvironmentType = "none"
)

if (-not $ApiKey) {
    Write-Error "Error: OPENAI_API_KEY environment variable is not set. Set it with: `$env:OPENAI_API_KEY='sk-...'"
    exit 1
}

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
if (-not $AgentId) {
    $IdFile = Join-Path $ScriptDir ".agent_id"
    if (Test-Path $IdFile) {
        $AgentId = (Get-Content $IdFile -Raw).Trim()
    } else {
        Write-Error "No AgentId provided and .agent_id not found. Run .\create_agent.ps1 first or pass -AgentId 'agent_...'"
        exit 1
    }
}

Write-Host "Starting session for Agent: $AgentId" -ForegroundColor Cyan
Write-Host "Project: $ProjectId | Environment: $EnvironmentType" -ForegroundColor Gray
Write-Host "Initial Prompt: $Prompt`n" -ForegroundColor Yellow
Write-Host "--- Streaming Session Output ---`n" -ForegroundColor Green

$sessionBody = @{
    agent_id = $AgentId
    environment = @{
        type = $EnvironmentType
    }
    input = $Prompt
    stream = $true
} | ConvertTo-Json -Compress

curl.exe --no-buffer --silent --show-error --fail-with-body `
  -X POST "https://api.openai.com/v1/agents/sessions" `
  -H "Authorization: Bearer $ApiKey" `
  -H "OpenAI-Beta: agents=v1" `
  -H "OpenAI-Project: $ProjectId" `
  -H "Content-Type: application/json" `
  --data $sessionBody
