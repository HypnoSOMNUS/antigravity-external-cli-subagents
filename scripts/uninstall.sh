#!/usr/bin/env bash
set -euo pipefail

# Cleanly removes the external-cli-subagents Antigravity plugin on macOS / Linux.
PLUGIN_DIR="${HOME}/.gemini/config/plugins/external-cli-subagents"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --plugin-dir) PLUGIN_DIR="$2"; shift 2 ;;
    -h|--help)
      echo "Usage: bash scripts/uninstall.sh [--plugin-dir DIR]"
      exit 0
      ;;
    *) echo "Unknown option: $1" >&2; exit 1 ;;
  esac
done

if [[ -d "${PLUGIN_DIR}" ]]; then
  rm -rf "${PLUGIN_DIR}"
  echo "Removed plugin directory: ${PLUGIN_DIR}"
else
  echo "Plugin directory not found (already removed): ${PLUGIN_DIR}"
fi

echo "Done. Your local Codex and DSH CLI configurations were left untouched."
