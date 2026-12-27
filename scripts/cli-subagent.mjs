#!/usr/bin/env node
/**
 * Cross-platform zero-dependency Node.js helper for delegating parallel subtasks
 * to local external CLIs (Codex & DSH) from Antigravity.
 *
 * Features:
 * - Dynamic model & reasoning-effort discovery with 6-hour fingerprint-invalidated cache
 * - Cross-platform binary resolution (Windows Appx/PATH, macOS/Linux PATH & symlinks)
 * - Task-adaptive tiers (--tier fast|standard|deep|highest) + explicit --model/--effort overrides
 * - Read-only by default for conflict-free parallelism
 * - Single automatic fallback to user config defaults when an override is rejected
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const IS_WINDOWS = process.platform === 'win32';
const HOME = os.homedir();
const CODEX_CONFIG_PATH = path.join(HOME, '.codex', 'config.toml');
const DSH_HEADLESS_PATCH_PATH = path.join(HOME, '.dsh', 'profiles', 'headless', 'cordis.patch.yml');
const CACHE_PATH = path.join(os.tmpdir(), 'external-cli-subagents-model-cache.json');
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const MAX_BUFFER = 64 * 1024 * 1024;

function statMtimeMs(filePath) {
  if (!filePath) return 0;
  try {
    return fs.statSync(filePath).mtimeMs;
  } catch {
    return 0;
  }
}

function statSize(filePath) {
  if (!filePath) return 0;
  try {
    return fs.statSync(filePath).size;
  } catch {
    return 0;
  }
}

function ensureParentDir(filePath) {
  if (!filePath) return;
  const dir = path.dirname(path.resolve(filePath));
  fs.mkdirSync(dir, { recursive: true });
}

function readTextSafe(filePath) {
  try {
    return fs.readFileSync(filePath, 'utf8');
  } catch {
    return '';
  }
}

function findExecutableInPath(names) {
  const pathEnv = process.env.PATH || process.env.Path || '';
  const dirs = pathEnv.split(path.delimiter).filter(Boolean);
  for (const dir of dirs) {
    for (const name of names) {
      const candidate = path.join(dir, name);
      try {
        const st = fs.statSync(candidate);
        if (st.isFile()) return candidate;
      } catch {
        // Continue searching
      }
    }
  }
  return null;
}

export function parseCodexConfigTopLevel(tomlText) {
  const result = {
    model: null,
    model_reasoning_effort: null,
    model_provider: null,
    codex_cli_path: null,
  };
  let inTopLevel = true;
  for (const rawLine of tomlText.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    if (line.startsWith('[')) {
      inTopLevel = false;
    }
    if (inTopLevel) {
      const m = line.match(/^([A-Za-z0-9_]+)\s*=\s*["']([^"']+)["']/);
      if (m) {
        const [, key, val] = m;
        if (key === 'model' || key === 'model_reasoning_effort' || key === 'model_provider') {
          result[key] = val;
        }
      }
    } else if (!result.codex_cli_path) {
      const m = line.match(/^CODEX_CLI_PATH\s*=\s*['"]([^'"]+)['"]/);
      if (m) result.codex_cli_path = m[1];
    }
  }
  return result;
}

export function parseDshHeadlessPatch(yamlText) {
  const result = {
    provider: 'deepseek-official',
    model: null,
    reasoningEffort: null,
  };
  const lines = yamlText.split(/\r?\n/);
  let inTarget = false;
  for (const rawLine of lines) {
    if (/^\s*-\s+id\s*:\s*agent-default-model\b/.test(rawLine)) {
      inTarget = true;
      continue;
    }
    if (inTarget && /^\s*-\s+id\s*:/.test(rawLine)) {
      break;
    }
    if (!inTarget) continue;
    const providerMatch = rawLine.match(/^\s+provider\s*:\s*["']?([^\s"']+)["']?/);
    if (providerMatch) result.provider = providerMatch[1];
    const modelMatch = rawLine.match(/^\s+model\s*:\s*["']?([^\s"']+)["']?/);
    if (modelMatch) result.model = modelMatch[1];
    const effortMatch = rawLine.match(/^\s+reasoningEffort\s*:\s*["']?([^\s"']+)["']?/);
    if (effortMatch) result.reasoningEffort = effortMatch[1];
  }
  return result;
}

export function locateCodexExe(configInfo) {
  if (process.env.CODEX_CLI_PATH && fs.existsSync(process.env.CODEX_CLI_PATH)) {
    return process.env.CODEX_CLI_PATH;
  }
  if (IS_WINDOWS) {
    try {
      const psCmd =
        "$p = Get-AppxPackage -Name 'OpenAI.Codex' | Sort-Object Version -Descending | Select-Object -First 1; " +
        "if ($p) { Join-Path $p.InstallLocation 'app\\resources\\codex.exe' }";
      const out = execFileSync('powershell.exe', ['-NoProfile', '-Command', psCmd], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
        timeout: 10000,
        maxBuffer: MAX_BUFFER,
      }).trim();
      if (out && fs.existsSync(out)) return out;
    } catch {
      // Fall through
    }
  }
  if (configInfo?.codex_cli_path && fs.existsSync(configInfo.codex_cli_path)) {
    return configInfo.codex_cli_path;
  }
  const candidates = IS_WINDOWS ? ['codex.exe', 'codex.cmd', 'codex'] : ['codex'];
  return findExecutableInPath(candidates);
}

export function locateDsh() {
  let cmdPath = null;
  if (process.env.DSH_CLI_PATH && fs.existsSync(process.env.DSH_CLI_PATH)) {
    cmdPath = process.env.DSH_CLI_PATH;
  }
  if (!cmdPath) {
    const candidates = IS_WINDOWS ? ['dsh.cmd', 'dsh.exe', 'dsh'] : ['dsh'];
    cmdPath = findExecutableInPath(candidates);
  }
  if (!cmdPath && IS_WINDOWS) {
    const fallback = path.join(HOME, 'AppData', 'Local', 'Programs', 'nodejs', 'dsh.cmd');
    if (fs.existsSync(fallback)) cmdPath = fallback;
  }

  let binJs = null;
  let pkgPath = null;
  let version = null;
  if (cmdPath) {
    const dir = path.dirname(cmdPath);
    const candidateBins = [
      path.join(dir, 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js'),
      path.join(dir, '..', 'lib', 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js'),
    ];
    for (const c of candidateBins) {
      if (fs.existsSync(c)) {
        binJs = path.resolve(c);
        break;
      }
    }
    if (!binJs) {
      try {
        const real = fs.realpathSync(cmdPath);
        if (real.endsWith('.js') || real.endsWith('.mjs')) {
          binJs = real;
        }
      } catch {
        // Ignore symlink resolution errors
      }
    }
    const candidatePkgs = [
      ...(binJs ? [path.resolve(path.dirname(binJs), '..', 'package.json')] : []),
      path.join(dir, 'node_modules', '@deepseek-ai', 'dsh', 'package.json'),
      path.join(dir, '..', 'lib', 'node_modules', '@deepseek-ai', 'dsh', 'package.json'),
    ];
    for (const c of candidatePkgs) {
      if (fs.existsSync(c)) {
        pkgPath = path.resolve(c);
        try {
          version = JSON.parse(fs.readFileSync(pkgPath, 'utf8')).version || null;
        } catch {
          version = null;
        }
        break;
      }
    }
  }
  return { cmdPath, binJs, pkgPath, version };
}

function runCodexRaw(codexExe, args, options = {}) {
  const opts = {
    encoding: 'utf8',
    maxBuffer: MAX_BUFFER,
    ...options,
  };
  if (IS_WINDOWS && /\.(cmd|bat)$/i.test(codexExe)) {
    return spawnSync(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', codexExe, ...args], opts);
  }
  return spawnSync(codexExe, args, opts);
}

function runDshRaw(dshInfo, args, options = {}) {
  const opts = {
    encoding: 'utf8',
    maxBuffer: MAX_BUFFER,
    ...options,
  };
  if (dshInfo.binJs) {
    return spawnSync(process.execPath, [dshInfo.binJs, ...args], opts);
  }
  if (dshInfo.cmdPath) {
    if (IS_WINDOWS && /\.(cmd|bat)$/i.test(dshInfo.cmdPath)) {
      return spawnSync(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', dshInfo.cmdPath, ...args], opts);
    }
    return spawnSync(dshInfo.cmdPath, args, opts);
  }
  throw new Error('dsh CLI not found on this machine.');
}

export function pickCodexEfforts(supportedEfforts) {
  const list = Array.isArray(supportedEfforts) ? supportedEfforts.filter(Boolean) : [];
  const nonPersistent = list.filter((e) => e !== 'persistent');
  const highest = nonPersistent.length
    ? nonPersistent[nonPersistent.length - 1]
    : list[list.length - 1] || 'high';
  const deep = list.includes('max')
    ? 'max'
    : list.includes('xhigh')
      ? 'xhigh'
      : highest;
  const standard = list.includes('high')
    ? 'high'
    : list.includes('xhigh')
      ? 'xhigh'
      : highest;
  const fast = list.includes('medium')
    ? 'medium'
    : list.includes('low')
      ? 'low'
      : standard;
  return { fast, standard, deep, highest, supported: list };
}

function probeCodex(codexExe, configDefault) {
  if (!codexExe) {
    return {
      available: false,
      exePath: null,
      configDefault,
      catalogModels: [],
      latestFlagship: configDefault.model,
      tiers: {
        fast: { model: configDefault.model, effort: 'medium' },
        standard: { model: configDefault.model, effort: 'high' },
        deep: { model: configDefault.model, effort: 'max' },
        highest: { model: configDefault.model, effort: configDefault.model_reasoning_effort || 'high' },
      },
      supportedEfforts: [],
    };
  }

  let catalogModels = [];
  try {
    const res = runCodexRaw(codexExe, ['debug', 'models'], {
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 15000,
    });
    if (res.status === 0 && res.stdout) {
      const parsed = JSON.parse(res.stdout);
      const models = Array.isArray(parsed?.models) ? parsed.models : [];
      catalogModels = models
        .filter((m) => m && m.visibility === 'list' && m.slug)
        .sort((a, b) => (a.priority ?? 999999) - (b.priority ?? 999999))
        .map((m) => ({
          slug: m.slug,
          displayName: m.display_name || m.slug,
          priority: m.priority ?? null,
          defaultReasoningLevel: m.default_reasoning_level || null,
          supportedEfforts: (m.supported_reasoning_levels || []).map((x) => x.effort).filter(Boolean),
        }));
    }
  } catch {
    catalogModels = [];
  }

  const flagship = catalogModels[0] || null;
  const flagshipModel = flagship?.slug || configDefault.model;
  const efforts = pickCodexEfforts(flagship?.supportedEfforts);

  return {
    available: true,
    exePath: codexExe,
    configDefault,
    catalogModels,
    latestFlagship: flagshipModel,
    tiers: {
      fast: { model: flagshipModel, effort: efforts.fast },
      standard: { model: flagshipModel, effort: efforts.standard },
      deep: { model: flagshipModel, effort: efforts.deep },
      highest: { model: flagshipModel, effort: efforts.highest },
    },
    supportedEfforts: efforts.supported,
  };
}

function extractVersionScore(text) {
  if (!text) return 0;
  const matches = [...text.matchAll(/(?:v|deepseek[-_\s]*)(\d+(?:\.\d+)?)/gi)];
  let best = 0;
  for (const m of matches) {
    const num = Number.parseFloat(m[1]);
    if (Number.isFinite(num) && num > best) best = num;
  }
  return best;
}

export function extractDshSchemaModels(schemaObj) {
  const found = new Map();
  const stack = [schemaObj];
  while (stack.length) {
    const cur = stack.pop();
    if (!cur || typeof cur !== 'object') continue;
    if (Array.isArray(cur)) {
      for (const item of cur) stack.push(item);
      continue;
    }
    if (cur.models && typeof cur.models === 'object' && Array.isArray(cur.models.default)) {
      for (const item of cur.models.default) {
        if (item && typeof item === 'object' && typeof item.id === 'string' && item.id) {
          if (!found.has(item.id)) {
            found.set(item.id, {
              id: item.id,
              name: item.name || item.id,
              description: item.description || '',
              contextWindow: item.contextWindow || null,
            });
          }
        }
      }
    }
    for (const val of Object.values(cur)) {
      if (val && typeof val === 'object') stack.push(val);
    }
  }
  return [...found.values()];
}

export function pickDshTiers(models, profileDefault) {
  const provider = profileDefault?.provider || 'deepseek-official';
  const fallbackModel = profileDefault?.model || null;
  const fallbackEffort = profileDefault?.reasoningEffort || 'high';

  if (!models.length) {
    return {
      fast: { provider, model: fallbackModel, reasoningEffort: fallbackEffort },
      highest: { provider, model: fallbackModel, reasoningEffort: 'max' },
    };
  }

  const scoreHighest = (m) => {
    const label = `${m.id} ${m.name}`;
    let score = extractVersionScore(label) * 10;
    if (/\b(pro|ultra|max|reasoner|flagship)\b|[-_](pro|ultra|max|reasoner|r\d+)/i.test(label)) {
      score += 100;
    }
    if (/stronger|difficult reasoning|complex|quality-critical/i.test(m.description || '')) {
      score += 60;
    }
    if (/flash|lite|mini|fast|nano|small/i.test(label)) {
      score -= 50;
    }
    return score;
  };

  const scoreFast = (m) => {
    const label = `${m.id} ${m.name}`;
    let score = extractVersionScore(label) * 10;
    if (/flash|lite|mini|fast/i.test(label)) {
      score += 100;
    }
    if (/pro|ultra|reasoner/i.test(label)) {
      score -= 50;
    }
    if (fallbackModel && m.id === fallbackModel) score += 5;
    return score;
  };

  const highestModel = [...models].sort((a, b) => scoreHighest(b) - scoreHighest(a))[0];
  const fastModel = [...models].sort((a, b) => scoreFast(b) - scoreFast(a))[0];

  return {
    fast: {
      provider,
      model: fastModel.id,
      reasoningEffort: fallbackEffort,
    },
    highest: {
      provider,
      model: highestModel.id,
      reasoningEffort: 'max',
    },
  };
}

function probeDsh(dshInfo, profileDefault) {
  if (!dshInfo.cmdPath && !dshInfo.binJs) {
    return {
      available: false,
      ...dshInfo,
      profileDefault,
      schemaModels: [],
      tiers: pickDshTiers([], profileDefault),
    };
  }

  let schemaModels = [];
  try {
    const res = runDshRaw(dshInfo, ['--profile', 'headless', '--dump-config-schema'], {
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 20000,
    });
    if (res.status === 0 && res.stdout) {
      const schemaObj = JSON.parse(res.stdout);
      schemaModels = extractDshSchemaModels(schemaObj);
    }
  } catch {
    schemaModels = [];
  }

  return {
    available: true,
    ...dshInfo,
    profileDefault,
    schemaModels,
    tiers: pickDshTiers(schemaModels, profileDefault),
  };
}

function tryFastCacheHit(codexConfigMtimeMs, dshPatchMtimeMs) {
  try {
    const cached = JSON.parse(fs.readFileSync(CACHE_PATH, 'utf8'));
    if (!cached || !cached.fingerprint || !cached.data) return null;
    const fresh = Date.now() - (cached.timestamp || 0) < CACHE_TTL_MS;
    if (!fresh) return null;

    const fp = cached.fingerprint;
    if (fp.codexConfigMtimeMs !== codexConfigMtimeMs) return null;
    if (fp.dshPatchMtimeMs !== dshPatchMtimeMs) return null;

    if (process.env.CODEX_CLI_PATH && process.env.CODEX_CLI_PATH !== fp.codexExe) return null;
    if (process.env.DSH_CLI_PATH && process.env.DSH_CLI_PATH !== fp.dshCmd) return null;
    if (fp.codexExe && !fs.existsSync(fp.codexExe)) return null;
    if (fp.dshCmd && !fs.existsSync(fp.dshCmd)) return null;
    if (fp.dshBinJs && !fs.existsSync(fp.dshBinJs)) return null;
    if (fp.dshPkgPath && statMtimeMs(fp.dshPkgPath) !== fp.dshPkgMtimeMs) return null;

    return { ...cached.data, cached: true };
  } catch {
    return null;
  }
}

export function resolveAll({ refresh = false } = {}) {
  const codexConfigMtimeMs = statMtimeMs(CODEX_CONFIG_PATH);
  const dshPatchMtimeMs = statMtimeMs(DSH_HEADLESS_PATCH_PATH);

  if (!refresh) {
    const hit = tryFastCacheHit(codexConfigMtimeMs, dshPatchMtimeMs);
    if (hit) return hit;
  }

  const codexConfigDefault = parseCodexConfigTopLevel(readTextSafe(CODEX_CONFIG_PATH));
  const dshProfileDefault = parseDshHeadlessPatch(readTextSafe(DSH_HEADLESS_PATCH_PATH));
  const codexExe = locateCodexExe(codexConfigDefault);
  const dshInfo = locateDsh();

  const fingerprint = {
    codexExe,
    codexConfigMtimeMs,
    dshCmd: dshInfo.cmdPath,
    dshBinJs: dshInfo.binJs,
    dshPkgPath: dshInfo.pkgPath,
    dshPkgMtimeMs: statMtimeMs(dshInfo.pkgPath),
    dshVersion: dshInfo.version,
    dshPatchMtimeMs,
  };

  const data = {
    resolvedAt: new Date().toISOString(),
    platform: process.platform,
    codex: probeCodex(codexExe, codexConfigDefault),
    dsh: probeDsh(dshInfo, dshProfileDefault),
  };

  try {
    const tmpPath = `${CACHE_PATH}.${process.pid}.${Math.random().toString(16).slice(2)}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify({ timestamp: Date.now(), fingerprint, data }, null, 2), 'utf8');
    fs.renameSync(tmpPath, CACHE_PATH);
  } catch {
    // Ignore cache write races
  }

  return { ...data, cached: false };
}

export function parseFlags(argv) {
  const flags = { _: [], addDirs: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--refresh') flags.refresh = true;
    else if (arg === '--json') flags.json = true;
    else if (arg === '--no-fallback') flags.noFallback = true;
    else if (arg === '--dry-run') flags.dryRun = true;
    else if (arg === '-h' || arg === '--help') flags.help = true;
    else if (arg === '--tier' && i + 1 < argv.length) flags.tier = argv[++i];
    else if ((arg === '-m' || arg === '--model') && i + 1 < argv.length) flags.model = argv[++i];
    else if (arg === '--effort' && i + 1 < argv.length) flags.effort = argv[++i];
    else if ((arg === '-s' || arg === '--sandbox') && i + 1 < argv.length) flags.sandbox = argv[++i];
    else if (arg === '--permission-mode' && i + 1 < argv.length) flags.permissionMode = argv[++i];
    else if (arg === '--approval-policy' && i + 1 < argv.length) flags.approvalPolicy = argv[++i];
    else if ((arg === '-C' || arg === '--cwd') && i + 1 < argv.length) flags.cwd = argv[++i];
    else if ((arg === '-o' || arg === '--out') && i + 1 < argv.length) flags.out = argv[++i];
    else if (arg === '--prompt' && i + 1 < argv.length) flags.prompt = argv[++i];
    else if (arg === '--prompt-file' && i + 1 < argv.length) flags.promptFile = argv[++i];
    else if (arg === '--session-id' && i + 1 < argv.length) flags.sessionId = argv[++i];
    else if (arg === '--timeout' && i + 1 < argv.length) flags.timeout = Number(argv[++i]);
    else if (arg === '--add-dir' && i + 1 < argv.length) flags.addDirs.push(argv[++i]);
    else flags._.push(arg);
  }
  return flags;
}

function getTimeoutMs(flags) {
  if (typeof flags.timeout === 'number' && Number.isFinite(flags.timeout) && flags.timeout > 0) {
    return Math.round(flags.timeout * 1000);
  }
  return undefined;
}

function reportSpawnError(res, label, timeoutMs) {
  if (!res?.error) return false;
  if (res.error.code === 'ETIMEDOUT') {
    process.stderr.write(`[cli-subagent] ${label} timed out after ${Math.round((timeoutMs || 0) / 1000)}s.\n`);
    process.exitCode = 124;
    return true;
  }
  process.stderr.write(`[cli-subagent] ${label} spawn error: ${res.error.code || ''} ${res.error.message}\n`);
  process.exitCode = 1;
  return true;
}

function readPrompt(flags) {
  if (flags.promptFile) {
    return fs.readFileSync(flags.promptFile, 'utf8');
  }
  if (typeof flags.prompt === 'string') {
    return flags.prompt;
  }
  if (!process.stdin.isTTY) {
    return fs.readFileSync(0, 'utf8');
  }
  return '';
}

export function looksLikeOverrideRejection(text) {
  return /\b(model|reasoning|effort|unsupported|not[\s_-]?found|invalid|unknown|does not exist|400|404)\b/i.test(
    text || ''
  );
}

function runCodex(flags) {
  const info = resolveAll({ refresh: Boolean(flags.refresh) });
  const codex = info.codex;
  if (!codex.available || !codex.exePath) {
    process.stderr.write('[cli-subagent] codex CLI not found. Install Codex CLI or set CODEX_CLI_PATH.\n');
    process.exitCode = 1;
    return;
  }

  let tierName = (flags.tier || 'standard').toLowerCase();
  if (!codex.tiers[tierName]) {
    process.stderr.write(`[cli-subagent] Unknown Codex tier "${flags.tier}"; using "standard".\n`);
    tierName = 'standard';
  }
  const tierSpec = codex.tiers[tierName] || codex.tiers.standard || codex.tiers.highest;
  const targetModel = flags.model || tierSpec.model || codex.configDefault.model;
  const matchedCatalogModel = (codex.catalogModels || []).find((m) => m.slug === targetModel);
  const modelEfforts = matchedCatalogModel ? pickCodexEfforts(matchedCatalogModel.supportedEfforts) : null;
  const tierEffortForModel = modelEfforts?.[tierName] || tierSpec.effort;
  const targetEffort = flags.effort || tierEffortForModel || codex.configDefault.model_reasoning_effort;
  const sandbox = flags.sandbox || 'read-only';
  const approvalPolicy = flags.approvalPolicy || 'never';
  const timeoutMs = getTimeoutMs(flags);

  const baseArgs = [
    'exec',
    '--skip-git-repo-check',
    '--ephemeral',
    '-s',
    sandbox,
    '-c',
    `approval_policy=${approvalPolicy}`,
  ];
  if (flags.cwd) baseArgs.push('-C', flags.cwd);
  if (flags.out) baseArgs.push('-o', flags.out);
  if (flags.json) baseArgs.push('--json');

  const overrideArgs = [];
  if (targetModel && targetModel !== codex.configDefault.model) {
    overrideArgs.push('-m', targetModel);
  }
  if (targetEffort && targetEffort !== codex.configDefault.model_reasoning_effort) {
    overrideArgs.push('-c', `model_reasoning_effort=${targetEffort}`);
  }

  const primaryArgs = [...baseArgs, ...overrideArgs, '-'];
  const fallbackArgs = [...baseArgs, '-'];

  if (flags.dryRun) {
    process.stdout.write(
      JSON.stringify(
        {
          tool: 'codex',
          exePath: codex.exePath,
          cached: info.cached,
          tier: tierName,
          resolvedModel: targetModel,
          resolvedEffort: targetEffort,
          configDefault: codex.configDefault,
          timeoutSec: timeoutMs ? timeoutMs / 1000 : null,
          overrideUsed: overrideArgs.length > 0,
          args: primaryArgs,
          fallbackArgs: overrideArgs.length > 0 && !flags.noFallback ? fallbackArgs : null,
        },
        null,
        2
      ) + '\n'
    );
    return;
  }

  const prompt = readPrompt(flags);
  if (!prompt.trim()) {
    process.stderr.write('[cli-subagent] No prompt provided (pass via stdin, --prompt, or --prompt-file).\n');
    process.exitCode = 2;
    return;
  }

  if (flags.out) ensureParentDir(flags.out);
  const preOutMtime = flags.out ? statMtimeMs(flags.out) : 0;

  process.stderr.write(
    `[cli-subagent] codex model=${targetModel || 'default'} effort=${targetEffort || 'default'} sandbox=${sandbox}` +
      `${flags.cwd ? ` cwd=${flags.cwd}` : ''}\n`
  );

  const spawnOpts = {
    input: prompt,
    stdio: ['pipe', 'pipe', 'pipe'],
    ...(timeoutMs ? { timeout: timeoutMs } : {}),
  };

  const res = runCodexRaw(codex.exePath, primaryArgs, spawnOpts);
  if (reportSpawnError(res, 'codex', timeoutMs)) {
    if (res.stdout) process.stdout.write(res.stdout);
    if (res.stderr) process.stderr.write(res.stderr);
    return;
  }

  const combined = `${res.stderr || ''}\n${res.stdout || ''}`;
  const freshOutWritten = flags.out
    ? statSize(flags.out) > 0 && statMtimeMs(flags.out) !== preOutMtime
    : false;
  const shouldFallback =
    res.status !== 0 &&
    overrideArgs.length > 0 &&
    !flags.noFallback &&
    (looksLikeOverrideRejection(combined) || (!res.stdout?.trim() && !freshOutWritten));

  if (shouldFallback) {
    process.stderr.write(
      `[cli-subagent] Codex override (${targetModel} / ${targetEffort}) failed (exit ${res.status}); ` +
        `retrying with config.toml defaults (${codex.configDefault.model || 'default'} / ${codex.configDefault.model_reasoning_effort || 'default'})...\n`
    );
    const retry = runCodexRaw(codex.exePath, fallbackArgs, spawnOpts);
    if (reportSpawnError(retry, 'codex (fallback)', timeoutMs)) {
      if (retry.stdout) process.stdout.write(retry.stdout);
      if (retry.stderr) process.stderr.write(retry.stderr);
      return;
    }
    if (retry.stdout) process.stdout.write(retry.stdout);
    if (retry.stderr) process.stderr.write(retry.stderr);
    process.exitCode = retry.status ?? 1;
    return;
  }

  if (res.stdout) process.stdout.write(res.stdout);
  if (res.stderr) process.stderr.write(res.stderr);
  process.exitCode = res.status ?? 1;
}

function runDsh(flags) {
  const info = resolveAll({ refresh: Boolean(flags.refresh) });
  const dsh = info.dsh;
  if (!dsh.available) {
    process.stderr.write('[cli-subagent] dsh CLI not found. Install DSH CLI or set DSH_CLI_PATH.\n');
    process.exitCode = 1;
    return;
  }

  let tierName = (flags.tier || 'fast').toLowerCase();
  if (!dsh.tiers[tierName]) {
    process.stderr.write(`[cli-subagent] Unknown DSH tier "${flags.tier}"; using "fast".\n`);
    tierName = 'fast';
  }
  const tierSpec = dsh.tiers[tierName] || dsh.tiers.fast;
  const provider = tierSpec.provider || dsh.profileDefault.provider || 'deepseek-official';
  const targetModel = flags.model || tierSpec.model || dsh.profileDefault.model;
  const targetEffort = flags.effort || tierSpec.reasoningEffort || dsh.profileDefault.reasoningEffort;

  const permissionMode = flags.permissionMode || 'read-only';
  const approvalPolicy = flags.approvalPolicy || 'never';
  const timeoutMs = getTimeoutMs(flags);

  const needsPatch = Boolean(
    targetModel &&
      (targetModel !== dsh.profileDefault.model ||
        (targetEffort && targetEffort !== dsh.profileDefault.reasoningEffort))
  );

  const patchContent = needsPatch
    ? [
        '- id: agent-default-model',
        '  config:',
        `    provider: ${provider}`,
        `    model: ${targetModel}`,
        ...(targetEffort ? [`    reasoningEffort: ${targetEffort}`] : []),
        '',
      ].join('\n')
    : null;

  const buildArgs = (patchPath) => {
    const args = ['--profile', 'headless'];
    if (patchPath) args.push('--patch', patchPath);
    args.push('--permission-mode', permissionMode, '--approval-policy', approvalPolicy);
    if (flags.sessionId) args.push('--session-id', flags.sessionId);
    if (flags.json) args.push('--json');
    for (const dir of flags.addDirs) args.push('--add-dir', dir);
    args.push('-');
    return args;
  };

  if (flags.dryRun) {
    process.stdout.write(
      JSON.stringify(
        {
          tool: 'dsh',
          entrypoint: dsh.binJs ? `${process.execPath} ${dsh.binJs}` : dsh.cmdPath,
          cached: info.cached,
          tier: tierName,
          resolvedModel: targetModel,
          resolvedEffort: targetEffort,
          profileDefault: dsh.profileDefault,
          timeoutSec: timeoutMs ? timeoutMs / 1000 : null,
          needsPatch,
          patchContent,
          args: buildArgs(needsPatch ? '<temp-patch.yml>' : null),
          fallbackArgs: needsPatch && !flags.noFallback ? buildArgs(null) : null,
        },
        null,
        2
      ) + '\n'
    );
    return;
  }

  const prompt = readPrompt(flags);
  if (!prompt.trim()) {
    process.stderr.write('[cli-subagent] No prompt provided (pass via stdin, --prompt, or --prompt-file).\n');
    process.exitCode = 2;
    return;
  }

  if (flags.out) ensureParentDir(flags.out);

  process.stderr.write(
    `[cli-subagent] dsh model=${targetModel || 'default'} effort=${targetEffort || 'default'} mode=${permissionMode}` +
      `${needsPatch ? ' (patched)' : ''}${flags.cwd ? ` cwd=${flags.cwd}` : ''}\n`
  );

  let tmpPatchPath = null;
  try {
    if (needsPatch && patchContent) {
      tmpPatchPath = path.join(
        os.tmpdir(),
        `dsh-subagent-patch-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}.yml`
      );
      fs.writeFileSync(tmpPatchPath, patchContent, 'utf8');
    }

    const spawnOpts = {
      input: prompt,
      cwd: flags.cwd || process.cwd(),
      stdio: ['pipe', 'pipe', 'pipe'],
      ...(timeoutMs ? { timeout: timeoutMs } : {}),
    };

    const res = runDshRaw(dsh, buildArgs(tmpPatchPath), spawnOpts);
    if (reportSpawnError(res, 'dsh', timeoutMs)) {
      if (res.stdout) process.stdout.write(res.stdout);
      if (res.stderr) process.stderr.write(res.stderr);
      return;
    }

    const combined = `${res.stderr || ''}\n${res.stdout || ''}`;
    const shouldFallback =
      res.status !== 0 &&
      needsPatch &&
      !flags.noFallback &&
      (looksLikeOverrideRejection(combined) || !res.stdout?.trim());

    if (shouldFallback) {
      process.stderr.write(
        `[cli-subagent] DSH patched override (${targetModel} / ${targetEffort}) failed (exit ${res.status}); ` +
          `retrying with default headless profile (${dsh.profileDefault.model || 'default'} / ${dsh.profileDefault.reasoningEffort || 'default'})...\n`
      );
      const retry = runDshRaw(dsh, buildArgs(null), spawnOpts);
      if (reportSpawnError(retry, 'dsh (fallback)', timeoutMs)) {
        if (retry.stdout) process.stdout.write(retry.stdout);
        if (retry.stderr) process.stderr.write(retry.stderr);
        return;
      }
      if (retry.stdout) {
        process.stdout.write(retry.stdout);
        if (flags.out) fs.writeFileSync(flags.out, retry.stdout, 'utf8');
      }
      if (retry.stderr) process.stderr.write(retry.stderr);
      process.exitCode = retry.status ?? 1;
      return;
    }

    if (res.stdout) {
      process.stdout.write(res.stdout);
      if (flags.out) fs.writeFileSync(flags.out, res.stdout, 'utf8');
    }
    if (res.stderr) process.stderr.write(res.stderr);
    process.exitCode = res.status ?? 1;
  } finally {
    if (tmpPatchPath) {
      try {
        fs.unlinkSync(tmpPatchPath);
      } catch {
        // Ignore cleanup errors
      }
    }
  }
}

function printHelp() {
  process.stdout.write(`Usage:
  node cli-subagent.mjs resolve [--refresh]
  node cli-subagent.mjs run codex [--tier fast|standard|deep|highest] [--model <slug>] [--effort <lvl>]
                                  [--sandbox read-only|workspace-write] [--approval-policy never|on-request]
                                  [--cwd <dir>] [--out <file>] [--timeout <sec>]
                                  [--prompt <text> | --prompt-file <path> | stdin] [--json] [--refresh] [--no-fallback] [--dry-run]
  node cli-subagent.mjs run dsh   [--tier fast|highest] [--model <id>] [--effort <lvl>]
                                  [--permission-mode read-only|workspace-write] [--approval-policy never|ask]
                                  [--cwd <dir>] [--add-dir <dir>] [--session-id <id>] [--out <file>] [--timeout <sec>]
                                  [--prompt <text> | --prompt-file <path> | stdin] [--json] [--refresh] [--no-fallback] [--dry-run]
`);
}

function main() {
  const args = process.argv.slice(2);
  const cmd = args[0];
  if (!cmd || cmd === '-h' || cmd === '--help') {
    printHelp();
    return;
  }

  if (cmd === 'resolve') {
    const flags = parseFlags(args.slice(1));
    const info = resolveAll({ refresh: Boolean(flags.refresh) });
    process.stdout.write(JSON.stringify(info, null, 2) + '\n');
    return;
  }

  if (cmd === 'run') {
    const target = args[1];
    const flags = parseFlags(args.slice(2));
    if (flags.help || !target) {
      printHelp();
      return;
    }
    if (target === 'codex') {
      runCodex(flags);
      return;
    }
    if (target === 'dsh') {
      runDsh(flags);
      return;
    }
    process.stderr.write(`[cli-subagent] Unknown target "${target}". Expected "codex" or "dsh".\n`);
    process.exitCode = 2;
    return;
  }

  process.stderr.write(`[cli-subagent] Unknown command "${cmd}".\n`);
  printHelp();
  process.exitCode = 2;
}

const isMainModule = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMainModule) {
  main();
}
