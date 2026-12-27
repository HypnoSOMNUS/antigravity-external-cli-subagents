import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  extractDshSchemaModels,
  looksLikeOverrideRejection,
  parseCodexConfigTopLevel,
  parseDshHeadlessPatch,
  parseFlags,
  pickCodexEfforts,
  pickDshTiers,
} from '../scripts/cli-subagent.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const HELPER_PATH = path.join(REPO_ROOT, 'scripts', 'cli-subagent.mjs');

test('plugin manifest and SVG logo exist and parse cleanly', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'plugin.json'), 'utf8'));
  assert.equal(manifest.name, 'external-cli-subagents');
  assert.ok(manifest.logo && fs.existsSync(path.join(REPO_ROOT, manifest.logo)));
});

test('parseCodexConfigTopLevel extracts top-level keys and CODEX_CLI_PATH', () => {
  const sample = `
# Sample config
model = "example-codex-model"
model_reasoning_effort = "high"
model_provider = "custom-proxy"

[env]
CODEX_CLI_PATH = "/usr/local/bin/codex"
model = "ignored-section-model"
`;
  const parsed = parseCodexConfigTopLevel(sample);
  assert.deepEqual(parsed, {
    model: 'example-codex-model',
    model_reasoning_effort: 'high',
    model_provider: 'custom-proxy',
    codex_cli_path: '/usr/local/bin/codex',
  });
});

test('parseDshHeadlessPatch reads agent-default-model block only', () => {
  const sample = `
- id: other-entry
  config:
    model: should-ignore
- id: agent-default-model
  config:
    provider: custom-provider
    model: example-fast-model
    reasoningEffort: medium
- id: trailing-entry
  config:
    model: also-ignored
`;
  const parsed = parseDshHeadlessPatch(sample);
  assert.deepEqual(parsed, {
    provider: 'custom-provider',
    model: 'example-fast-model',
    reasoningEffort: 'medium',
  });
});

test('pickCodexEfforts picks balanced tiers and excludes persistent from highest', () => {
  const efforts = pickCodexEfforts(['low', 'medium', 'high', 'xhigh', 'max', 'ultra', 'persistent']);
  assert.equal(efforts.fast, 'medium');
  assert.equal(efforts.standard, 'high');
  assert.equal(efforts.deep, 'max');
  assert.equal(efforts.highest, 'ultra');
});

test('extractDshSchemaModels & pickDshTiers distinguish fast vs flagship models', () => {
  const schema = {
    properties: {
      providers: {
        models: {
          default: [
            { id: 'model-v3-flash', name: 'Model v3 Flash', description: 'Fast lightweight model' },
            { id: 'model-v4-pro', name: 'Model v4 Pro', description: 'Stronger for difficult reasoning tasks' },
          ],
        },
      },
    },
  };
  const models = extractDshSchemaModels(schema);
  assert.equal(models.length, 2);
  const tiers = pickDshTiers(models, { provider: 'deepseek-official', model: 'model-v3-flash', reasoningEffort: 'high' });
  assert.equal(tiers.fast.model, 'model-v3-flash');
  assert.equal(tiers.highest.model, 'model-v4-pro');
  assert.equal(tiers.highest.reasoningEffort, 'max');
});

test('parseFlags parses multi-flag invocation cleanly', () => {
  const flags = parseFlags([
    '--tier', 'deep',
    '-m', 'sample-model',
    '--effort', 'high',
    '--sandbox', 'workspace-write',
    '--add-dir', '/tmp/a',
    '--add-dir', '/tmp/b',
    '--timeout', '120',
    '--dry-run',
  ]);
  assert.equal(flags.tier, 'deep');
  assert.equal(flags.model, 'sample-model');
  assert.equal(flags.effort, 'high');
  assert.equal(flags.sandbox, 'workspace-write');
  assert.deepEqual(flags.addDirs, ['/tmp/a', '/tmp/b']);
  assert.equal(flags.timeout, 120);
  assert.equal(flags.dryRun, true);
});

test('looksLikeOverrideRejection identifies provider model/effort errors', () => {
  assert.equal(looksLikeOverrideRejection('HTTP 400: unsupported reasoning effort level'), true);
  assert.equal(looksLikeOverrideRejection('Model not found: foo'), true);
  assert.equal(looksLikeOverrideRejection('All checks passed cleanly.'), false);
});

test('CLI --help runs cleanly with zero dependencies', () => {
  const out = execFileSync(process.execPath, [HELPER_PATH, '--help'], { encoding: 'utf8' });
  assert.match(out, /node cli-subagent\.mjs resolve/);
  assert.match(out, /run codex/);
  assert.match(out, /run dsh/);
});
