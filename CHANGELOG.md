# Changelog

All notable changes to **antigravity-external-cli-subagents** are documented here.

## [0.3.0] - 2026-12-27

### Added
- **Zero-dependency cross-platform orchestrator (`scripts/cli-subagent.mjs`)**: Supports Windows, macOS, and Linux with portable `PATH`/symlink binary discovery for `codex` and `dsh`, Windows Store `OpenAI.Codex` Appx detection, `CODEX_CLI_PATH` / `DSH_CLI_PATH` env overrides, dynamic model discovery, task-adaptive effort tiers, and single automatic fallback.
- **Proactive parallel delegation rules (`rules/AGENTS.md`)**: Guides Antigravity to fan out independent subtasks across built-in subagents, Codex CLI, and DSH CLI simultaneously, defaulting external workers to read-only for conflict-free parallelism.
- **One-click installers & uninstallers**: `scripts/install.ps1`, `scripts/uninstall.ps1`, `scripts/install.sh`, `scripts/uninstall.sh`, custom SVG plugin logo (`assets/logo.svg`), and bilingual docs (`README.md` / `README_EN.md`).
- **Self-contained Node.js test suite & 3-OS CI**: Built-in `node:test` unit tests (`tests/cli-subagent.test.mjs`) and GitHub Actions matrix (`ubuntu-latest`, `macos-latest`, `windows-latest` × Node 20 / 22).
