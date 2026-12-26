import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { analyzePatch, analyzeGitDiff } from '../tools/patch_guard.mjs';
import { lintContextFile } from '../tools/context_lint.mjs';
import { validateHandoff } from '../tools/handoff_check.mjs';

test('patch_guard: passes clean surgical edit', () => {
  const before = Array.from({ length: 60 }, (_, i) => `const line${i} = ${i};`).join('\n');
  const after = before.replace('const line10 = 10;', 'const line10 = 99;');
  const res = analyzePatch({ before, after, filePath: 'src/app.mjs' });
  assert.equal(res.ok, true);
  assert.equal(res.findings.length, 0);
});

test('patch_guard: catches accidental whole-file truncation', () => {
  const before = Array.from({ length: 80 }, (_, i) => `const line${i} = ${i};`).join('\n');
  const after = Array.from({ length: 15 }, (_, i) => `const line${i} = ${i};`).join('\n');
  const res = analyzePatch({ before, after, filePath: 'src/app.mjs' });
  assert.equal(res.ok, false);
  assert.ok(res.findings.some((f) => f.code === 'TRUNCATION_RISK'));
});

test('patch_guard: catches lazy elision comments and merge conflicts in diff', () => {
  const diff = [
    '+++ b/src/server.mjs',
    '+// ... existing code ...',
    '+<<<<<<< HEAD',
    '+const a = 1;',
  ].join('\n');
  const res = analyzeGitDiff(diff);
  assert.equal(res.ok, false);
  assert.ok(res.findings.some((f) => f.code === 'LAZY_ELISION'));
  assert.ok(res.findings.some((f) => f.code === 'CONFLICT_MARKER'));
});

test('context_lint: passes concise AGENTS.md and flags vague rules + token bloat', () => {
  const clean = '# AGENTS.md\n\n- Run `node --test` before pushing.\n';
  const cleanRes = lintContextFile(clean, 'AGENTS.md');
  assert.equal(cleanRes.ok, true);
  assert.equal(cleanRes.findings.length, 0);

  const noisy = 'Always remember to check tests.\n' + 'word '.repeat(2100);
  const noisyRes = lintContextFile(noisy, 'AGENTS.md', { maxTokens: 2000 });
  assert.equal(noisyRes.ok, false);
  assert.ok(noisyRes.findings.some((f) => f.code === 'NON_DETERMINISTIC_RULE'));
  assert.ok(noisyRes.findings.some((f) => f.code === 'TOKEN_BUDGET_EXCEEDED'));
});

test('handoff_check: passes disjoint lanes and catches parent/child path overlap', () => {
  const valid = {
    goal: 'Build feature',
    base_ref: 'main@abc123',
    verify_cmd: 'node --test',
    lanes: [
      { id: 'a', agent: 'worker', owned_paths: ['src/auth.mjs'], acceptance_criteria: ['passes unit tests'] },
      { id: 'b', agent: 'worker', owned_paths: ['tests/auth.test.mjs'], acceptance_criteria: ['covers edge cases'] },
    ],
  };
  assert.equal(validateHandoff(valid).ok, true);

  const overlapping = {
    ...valid,
    lanes: [
      { id: 'a', agent: 'worker', owned_paths: ['src/'], acceptance_criteria: ['ok'] },
      { id: 'b', agent: 'worker', owned_paths: ['src/auth.mjs'], acceptance_criteria: ['ok'] },
    ],
  };
  const res = validateHandoff(overlapping);
  assert.equal(res.ok, false);
  assert.ok(res.errors.some((e) => e.includes('Ownership collision')));
});

test('CLI smoke: context_lint exits 0 on clean temp file', () => {
  const tmp = path.join(os.tmpdir(), `agents-lint-${Date.now()}.md`);
  fs.writeFileSync(tmp, '# Short\nRun `node --test`.\n', 'utf8');
  try {
    const out = execFileSync(process.execPath, ['tools/context_lint.mjs', tmp, '--json'], {
      cwd: path.resolve(import.meta.dirname, '..'),
      encoding: 'utf8',
    });
    const parsed = JSON.parse(out);
    assert.equal(parsed.ok, true);
  } finally {
    fs.unlinkSync(tmp);
  }
});
