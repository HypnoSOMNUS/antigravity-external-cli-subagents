<#
.SYNOPSIS
    One-click installer for antigravity-external-cli-subagents on Windows.
.DESCRIPTION
    Installs the plugin into %USERPROFILE%\.gemini\config\plugins\external-cli-subagents
    and verifies Node.js availability. Does not modify your ~/.codex or ~/.dsh configs.
#>
param(
    [string]$PluginDir = ""
)

$ErrorActionPreference = "Stop"

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
if (-not $PluginDir) {
    $PluginDir = Join-Path $env:USERPROFILE ".gemini\config\plugins\external-cli-subagents"
}

$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if (-not $nodeCmd) {
    Write-Warning "Node.js ('node') was not found on PATH. Install Node.js 18+ to run cli-subagent.mjs."
} else {
    Write-Host "Using Node.js: $($nodeCmd.Source) ($(& $nodeCmd.Source -v))"
}

Write-Host "Installing external-cli-subagents plugin to: $PluginDir"
New-Item -ItemType Directory -Force -Path $PluginDir | Out-Null
foreach ($sub in @("assets", "rules", "scripts")) {
    New-Item -ItemType Directory -Force -Path (Join-Path $PluginDir $sub) | Out-Null
}
foreach ($f in @("plugin.json", "README.md", "LICENSE")) {
    $src = Join-Path $RepoRoot $f
    if (Test-Path -LiteralPath $src) {
        Copy-Item -LiteralPath $src -Destination (Join-Path $PluginDir $f) -Force
    }
}
Copy-Item -Path (Join-Path $RepoRoot "assets\*") -Destination (Join-Path $PluginDir "assets") -Force
Copy-Item -Path (Join-Path $RepoRoot "rules\*") -Destination (Join-Path $PluginDir "rules") -Force
Copy-Item -LiteralPath (Join-Path $RepoRoot "scripts\cli-subagent.mjs") -Destination (Join-Path $PluginDir "scripts\cli-subagent.mjs") -Force

Write-Host ""
Write-Host "Done! Open Antigravity -> Plugins -> External CLI Subagents (Codex & DSH) to toggle it anytime."
Write-Host "Quick check: node `"$PluginDir\scripts\cli-subagent.mjs`" resolve"
