# PowerShell script to create reusable agent definition using OpenAI Agents API directly via curl.exe
param (
    [string]$ApiKey = $env:OPENAI_API_KEY,
    [string]$ProjectId = "proj_0RoCvvIFZdMaD3ET234hp3Sc"
)

if (-not $ApiKey) {
    Write-Error "Error: OPENAI_API_KEY environment variable is not set. Set it with: `$env:OPENAI_API_KEY='sk-...'"
    exit 1
}

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$PayloadPath = Join-Path $ScriptDir "agent_definition.json"

Write-Host "Creating agent in project: $ProjectId..." -ForegroundColor Cyan

$response = curl.exe --silent --show-error --fail-with-body `
  -X POST "https://api.openai.com/v1/agents" `
  -H "Authorization: Bearer $ApiKey" `
  -H "OpenAI-Beta: agents=v1" `
  -H "OpenAI-Project: $ProjectId" `
  -H "Content-Type: application/json" `
  --data "@$PayloadPath"

Write-Host "`nResponse from OpenAI Agents API:" -ForegroundColor Green
Write-Host $response

try {
    $parsed = $response | ConvertFrom-Json
    if ($parsed.id) {
        $AgentId = $parsed.id
        Write-Host "`nSuccessfully created Agent ID: $AgentId" -ForegroundColor Yellow
        $AgentId | Out-File -FilePath (Join-Path $ScriptDir ".agent_id") -Encoding ascii
        Write-Host "Saved Agent ID to .agent_id" -ForegroundColor Gray
    }
} catch {
    Write-Warning "Could not parse JSON response for agent id."
}
