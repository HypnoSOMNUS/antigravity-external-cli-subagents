<p align="center">
  <img src="assets/logo.svg" width="96" height="96" alt="antigravity-external-cli-subagents logo" />
</p>

<h1 align="center">antigravity-external-cli-subagents</h1>

<p align="center">
  <a href="https://github.com/HypnoSOMNUS/antigravity-external-cli-subagents/actions/workflows/ci.yml"><img src="https://github.com/HypnoSOMNUS/antigravity-external-cli-subagents/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="MIT License" /></a>
  <img src="https://img.shields.io/badge/dependencies-Node.js%2018%2B%20stdlib%20only-brightgreen.svg" alt="Zero Dependencies" />
</p>

<p align="center">
  <a href="README.md">中文</a> | <b>English</b>
</p>

> **Zero-dependency Google Antigravity plugin for parallel external CLI delegation**: proactively fans out independent subtasks across local **Codex CLI**, **DSH CLI**, and built-in Antigravity subagents with dynamic model/effort discovery, read-only safety by default, and automatic fallback.

---

## Highlights

* **Proactive Parallel Delegation Rules (`rules/AGENTS.md`)**: Guides the Primary Agent to split multi-module exploration, multi-angle code reviews (correctness / security / performance), and design trade-offs across built-in Antigravity workers plus local `codex` and `dsh` processes concurrently.
* **Dynamic Model & Effort Discovery (`scripts/cli-subagent.mjs`)**:
  * **Codex CLI**: Auto-detects `codex` (Windows Store `OpenAI.Codex`, `CODEX_CLI_PATH`, or `PATH`) and queries `codex debug models` to resolve flagship models and effort tiers (`fast`, `standard`, `deep`, `highest`).
  * **DSH CLI**: Auto-detects `dsh` (`DSH_CLI_PATH`, `PATH`, or global npm package) and queries `dsh --profile headless --dump-config-schema` to pick `fast` vs `highest` models using non-destructive temporary `--patch` overlays.
  * **Smart Fingerprint Cache**: 6-hour TTL invalidated automatically whenever local config files or CLI versions change (`--refresh` forces immediate re-probe).
* **Safe Read-Only Parallelism & Automatic Fallback**: Defaults to `read-only` sandboxes so parallel workers never clobber workspace files, and retries once with bare user config defaults if an API provider rejects a model/effort override.
* **Zero External Dependencies (Windows / macOS / Linux)**: Uses only Node.js 18+ built-in modules—no `npm install` needed.

## Prerequisites

* **Node.js 18+**
* Local **Codex CLI** and/or **DSH CLI** installed and authenticated (having only one installed works seamlessly; unavailable CLIs are reported cleanly by `resolve`).

## Quick Install

### Windows (PowerShell)

```powershell
git clone https://github.com/HypnoSOMNUS/antigravity-external-cli-subagents.git
cd antigravity-external-cli-subagents
.\scripts\install.ps1
```

### macOS / Linux

```bash
git clone https://github.com/HypnoSOMNUS/antigravity-external-cli-subagents.git
cd antigravity-external-cli-subagents
bash scripts/install.sh
```

### Uninstall

Removes only the Antigravity plugin directory—never touches your `~/.codex` or `~/.dsh` configs:

```powershell
# Windows
.\scripts\uninstall.ps1
```

```bash
# macOS / Linux
bash scripts/uninstall.sh
```

## Quick Commands

```bash
# Inspect discovered local CLIs, models, and effort tiers (zero LLM cost)
node ~/.gemini/config/plugins/external-cli-subagents/scripts/cli-subagent.mjs resolve --refresh

# Dry-run Codex or DSH invocation without calling any API
node ~/.gemini/config/plugins/external-cli-subagents/scripts/cli-subagent.mjs run codex --tier standard --dry-run
node ~/.gemini/config/plugins/external-cli-subagents/scripts/cli-subagent.mjs run dsh --tier highest --dry-run
```

## Running Tests

```bash
node --test tests/cli-subagent.test.mjs
```

## Companion Plugins

* **🎙️ Multi-Agent Streaming TTS MCP**: [hachimic-voice-mcp](https://github.com/HypnoSOMNUS/hachimic-voice-mcp) — Zero-dependency multi-backend streaming voice MCP for Antigravity, OpenAI Codex (App / IDE / CLI), and DeepSeek DSH (HachiMic local AI cloning, OpenAI-compatible APIs, and built-in OS speech)
* **🔀 Parallel External CLI Subagents**: [antigravity-external-cli-subagents](https://github.com/HypnoSOMNUS/antigravity-external-cli-subagents) *(this repo)*

## License

Released under the [MIT License](LICENSE). Independent community plugin; not affiliated with OpenAI, DeepSeek, or Google.
