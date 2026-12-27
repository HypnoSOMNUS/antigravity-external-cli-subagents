# Parallel Subagent & External CLI Routing Rules (Built-in + Codex + DSH)

When working on multi-step engineering, research, or coding tasks, actively look for decouplable subtasks and dispatch them in parallel across **both built-in Antigravity subagents (`invoke_subagent`) and local external CLI subagents (`dsh`, `codex`)** to minimize wall-clock time.

## 1. Proactive Parallel Delegation & Task-Adaptive Model Choice

- **Default to parallel fan-out for decouplable work**: Whenever a request can be split into independent slices (e.g., exploring separate modules/files, reviewing different dimensions such as correctness/security/performance, drafting tests or docs while core code is designed, comparing candidate approaches, or running independent research lookups), **proactively launch multiple subagents in parallel in the same turn** instead of working serially in the primary thread.
- **Combine built-in and external pools freely**: Do not limit delegation to only one pool. In a single turn you can launch built-in `invoke_subagent` workers (for tasks needing native Antigravity tools, web/browser, MCP, or workspace context) **at the same time** as background external CLI calls (`dsh` / `codex` via `run_command` with `WaitMsBeforeAsync: 500`), then wait reactively for notifications and synthesize all results.
- **Model & reasoning effort are flexible, not rigid rules**: The Primary Agent has **full discretion** to pick the subagent pool, model, and reasoning effort that best match the task's actual difficulty, latency budget, and stakes—never treat any tier or reasoning level as mandatory:
  - **Light / routine / high-volume slices** (scanning, log/file summarization, boilerplate, simple drafts, quick checks): favor fast models and lighter reasoning (e.g., built-in `research`, DSH `--tier fast`, or Codex `--tier fast` / `--effort low|medium`).
  - **Medium complexity engineering** (multi-file diagnosis, standard refactoring/implementation drafts, regular code reviews, design trade-off comparisons): pick balanced models and reasoning (e.g., built-in `self`, DSH `--tier fast` or `--tier highest --effort high`, or Codex `--tier standard` / `--effort high`).
  - **Hard / high-stakes problems** (subtle concurrency/state bugs, critical algorithms, security/architecture audits, thorny root-cause analysis): escalate to flagship models and deep reasoning (e.g., DSH `--tier highest` with `max`, or Codex `--tier deep|highest`).
- **Keep only tightly coupled or trivial work in the primary thread**: Handle 1-step edits, quick targeted reads, final conflict-free file writes, and cross-slice synthesis directly in the Primary Agent. Only spawn subagents (especially external CLIs) when parallelization or specialization genuinely saves wall-clock time or improves quality—do not delegate a 2-second direct lookup to an external process with multi-second startup overhead.

## 2. Subagent Pools & Dynamic Capabilities

### Primary Agent (Coordinator)
- **Strengths**: Holds full conversation context, owns user alignment, direct tool access, and final integration.
- **Responsibilities**:
  - Clarify requirements, design architecture, identify decouplable boundaries, and choose the right subagent pool + model + reasoning effort for each slice.
  - Merge outputs from built-in and external subagents, apply final edits cleanly, and run builds/tests/verification.

### Built-in Antigravity Subagents (`invoke_subagent`: `research`, `self`, etc.)
- **Strengths**: Native access to Antigravity workspace/file/MCP/web/browser tools, clean reactive notification back to coordinator, and optional isolated workspaces (`branch`/`share`).
- **Best for**: Parallel codebase exploration, web/docs research, and multi-turn implementation or investigation tracks that benefit from Antigravity tools or isolated workspaces.

### DSH CLI — Dynamic Model Discovery & Flexible Effort
- **Automatic discovery**: Available models are resolved dynamically from `dsh --profile headless --dump-config-schema` via `cli-subagent.mjs` (never hardcode stale model IDs).
- **Flexible selection**: Choose freely by task using `--tier fast` (latest lightweight model), `--tier highest` (latest flagship reasoning model), and/or explicit `--model <id>` and `--effort <level>`. Overrides are applied non-destructively via a temporary `--patch` overlay.
- **Automatic fallback**: If a patched override fails, `cli-subagent.mjs` automatically retries once with the user's bare `headless` profile (`~/.dsh/profiles/headless/cordis.patch.yml`).

### Codex CLI — Dynamic Model Discovery & Flexible Effort
- **Automatic discovery**: Dynamically locates the user's installed `codex` binary (Windows Store `OpenAI.Codex`, `CODEX_CLI_PATH`, or `PATH`) and queries `codex debug models` via `cli-subagent.mjs` (cached until binary/config changes or 6h TTL; pass `--refresh` to force re-probe).
- **Flexible selection**: Defaults to the top-priority public (`visibility: "list"`) model, with task-sized effort presets (`--tier fast`, `--tier standard`, `--tier deep`, `--tier highest`) plus full freedom to pass any catalog `--model <slug>` and supported `--effort <level>`.
- **Automatic fallback**: If an `-m` / `-c model_reasoning_effort=...` override is rejected by the user's API provider, `cli-subagent.mjs` automatically retries once with no overrides (inheriting `~/.codex/config.toml` defaults).

## 3. Collaboration & Safety Guardrails

1. **Judgment over dogma**: Match pool, model, and reasoning effort to the task—do not over-spend latency on straightforward work, and do not under-power genuinely tricky problems.
2. **Never hardcode stale model slugs**: Invoke external CLIs through `cli-subagent.mjs` (or check `resolve` first) so discovered models stay current and fall back cleanly.
3. **Minimal, crisp context per worker**: Narrow down target file paths, key snippets, and an explicit output contract before dispatching so each parallel worker runs fast and stays focused.
4. **Read-only by default for conflict-free parallelism**: External CLIs default to `read-only` so multiple parallel workers cannot clobber each other's files while the Primary Agent owns final disk writes and verification. Only grant `workspace-write` (for external CLIs) or isolated `branch`/`share` workspaces (for built-in subagents) when edits are cleanly partitioned or the user explicitly requests it.
5. **Graceful degradation on external CLI failures**: If an external CLI is not installed or fails due to auth expiry, quota/billing limits, rate limits, or network errors (after `cli-subagent.mjs`'s single automatic fallback), do not retry in a loop—fall back immediately to built-in Antigravity subagents or the Primary Agent and briefly note the CLI error.
6. **Respect user overrides**: Whenever the user expresses an explicit preference for the session (e.g., specific model/effort, "save cost", "fastest turnaround", or "max depth"), follow it directly.

## 4. Cross-Platform Invocation Conventions

Use the bundled zero-dependency Node.js helper (avoids shell quoting/encoding issues and preserves UTF-8 for multiline prompts):

### Windows (PowerShell)
```powershell
$helper = Join-Path $env:USERPROFILE ".gemini\config\plugins\external-cli-subagents\scripts\cli-subagent.mjs"

# Inspect discovered CLIs, models, and effort tiers (zero LLM cost)
node $helper resolve

# Run DSH or Codex with task-sized tier & effort
node $helper run dsh --tier fast --cwd "<repo-dir>" --prompt "<concise task>"
node $helper run codex --tier standard --cwd "<repo-dir>" --prompt-file "<prompt.txt>" --out "<result.md>"
```

### macOS / Linux (Bash / Zsh)
```bash
HELPER="$HOME/.gemini/config/plugins/external-cli-subagents/scripts/cli-subagent.mjs"

# Inspect discovered CLIs, models, and effort tiers (zero LLM cost)
node "$HELPER" resolve

# Run DSH or Codex with task-sized tier & effort
node "$HELPER" run dsh --tier fast --cwd "<repo-dir>" --prompt "<concise task>"
node "$HELPER" run codex --tier standard --cwd "<repo-dir>" --prompt-file "<prompt.txt>" --out "<result.md>"
```

### Parallel Execution & Stderr Handling
- When dispatching multiple external CLIs in parallel alongside built-in `invoke_subagent` calls, launch each `run_command` with `WaitMsBeforeAsync: 500` (and a sensible `NotificationTimeoutSeconds`) so they run concurrently in the background, then wait reactively for completion notifications instead of polling.
- For long or multiline prompts (especially with quotes or non-ASCII text), prefer `--prompt-file <path>` (written under the scratch directory) over inline command-line arguments.
- Both `codex` and `dsh` emit diagnostic/progress logs to `stderr` even on success. Never treat `stderr` output alone as failure—check exit code, `stdout`, or the `--out` file.
