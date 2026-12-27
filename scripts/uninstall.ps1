<#
.SYNOPSIS
    Cleanly removes the external-cli-subagents Antigravity plugin on Windows.
.DESCRIPTION
    Does NOT touch your local Codex CLI, DSH CLI, ~/.codex, or ~/.dsh configurations.
#>
param(
    [string]$PluginDir = ""
)

$ErrorActionPreference = "Stop"

if (-not $PluginDir) {
    $PluginDir = Join-Path $env:USERPROFILE ".gemini\config\plugins\external-cli-subagents"
}

if (Test-Path -LiteralPath $PluginDir) {
    Remove-Item -LiteralPath $PluginDir -Recurse -Force
    Write-Host "Removed plugin directory: $PluginDir"
} else {
    Write-Host "Plugin directory not found (already removed): $PluginDir"
}

Write-Host "Done. Your local Codex and DSH CLI configurations were left untouched."
