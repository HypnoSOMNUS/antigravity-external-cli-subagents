#!/usr/bin/env bash
set -euo pipefail

# One-click installer for antigravity-external-cli-subagents on macOS / Linux.
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
PLUGIN_DIR="${HOME}/.gemini/config/plugins/external-cli-subagents"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --plugin-dir) PLUGIN_DIR="$2"; shift 2 ;;
    -h|--help)
      echo "Usage: bash scripts/install.sh [--plugin-dir DIR]"
      exit 0
      ;;
    *) echo "Unknown option: $1" >&2; exit 1 ;;
  esac
done

if command -v node >/dev/null 2>&1; then
  echo "Using Node.js: $(command -v node) ($(node -v))"
else
  echo "Warning: 'node' not found on PATH. Install Node.js 18+ to run cli-subagent.mjs." >&2
fi

echo "Installing external-cli-subagents plugin to: ${PLUGIN_DIR}"
mkdir -p "${PLUGIN_DIR}/assets" "${PLUGIN_DIR}/rules" "${PLUGIN_DIR}/scripts"
cp -f "${REPO_ROOT}/plugin.json" "${REPO_ROOT}/README.md" "${REPO_ROOT}/LICENSE" "${PLUGIN_DIR}/"
cp -f "${REPO_ROOT}/assets/"* "${PLUGIN_DIR}/assets/"
cp -f "${REPO_ROOT}/rules/"* "${PLUGIN_DIR}/rules/"
cp -f "${REPO_ROOT}/scripts/cli-subagent.mjs" "${PLUGIN_DIR}/scripts/cli-subagent.mjs"
chmod +x "${PLUGIN_DIR}/scripts/cli-subagent.mjs"

echo ""
echo "Done! Open Antigravity -> Plugins -> External CLI Subagents (Codex & DSH) to manage it."
echo "Quick check: node \"${PLUGIN_DIR}/scripts/cli-subagent.mjs\" resolve"
