#!/usr/bin/env node
/**
 * context_lint.mjs — Zero-dependency context hygiene linter for AGENTS.md / CLAUDE.md / MEMORY.md.
 * Audits line/token budgets, vague non-deterministic rules that belong in deterministic hooks,
 * and oversized directory-tree dumps.
 */
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

const VAGUE_RULE_RE = /\b(always remember|never forget|be careful|make sure to always|try your best|please do not forget)\b/i;
const TREE_LINE_RE = /^[\s│├└─|`-]{2,}\S+\/?$/;

export function lintContextFile(content, filePath = '<stdin>', opts = {}) {
  const maxLines = opts.maxLines ?? 150;
  const maxTokens = opts.maxTokens ?? 2000;
  const lines = (content || '').split('\n');
  const words = (content || '').trim() ? content.trim().split(/\s+/).length : 0;
  const estimatedTokens = Math.ceil(words * 1.33);
  const findings = [];

  if (lines.length > maxLines) {
    findings.push({
      severity: 'warn',
      code: 'LINE_BUDGET_EXCEEDED',
      file: filePath,
      message: `${lines.length} lines exceeds recommended max (${maxLines}). Move procedures into SKILL.md.`,
    });
  }

  if (estimatedTokens > maxTokens) {
    findings.push({
      severity: 'error',
      code: 'TOKEN_BUDGET_EXCEEDED',
      file: filePath,
      message: `~${estimatedTokens} tokens exceeds budget (${maxTokens}). Trim facts the agent can discover by reading the repo.`,
    });
  }

  let consecutiveTreeLines = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (VAGUE_RULE_RE.test(line)) {
      findings.push({
        severity: 'warn',
        code: 'NON_DETERMINISTIC_RULE',
        file: filePath,
        line: i + 1,
        message: `Vague prompt rule ("${line.trim().slice(0, 60)}"). If this is an invariant, enforce it with a deterministic hook or test.`,
      });
    }
    if (TREE_LINE_RE.test(line)) {
      consecutiveTreeLines++;
      if (consecutiveTreeLines === 16) {
        findings.push({
          severity: 'warn',
          code: 'DIRECTORY_DUMP',
          file: filePath,
          line: i + 1,
          message: 'Large directory tree dump (>15 lines). Agents discover file layouts faster with ls/find.',
        });
      }
    } else {
      consecutiveTreeLines = 0;
    }
  }

  return {
    ok: findings.every((f) => f.severity !== 'error'),
    file: filePath,
    lines: lines.length,
    words,
    estimatedTokens,
    findings,
  };
}

function main() {
  const args = process.argv.slice(2);
  const jsonMode = args.includes('--json');
  const maxLinesArg = args.find((a) => a.startsWith('--max-lines='));
  const maxTokensArg = args.find((a) => a.startsWith('--max-tokens='));
  const maxLines = maxLinesArg ? Number(maxLinesArg.split('=')[1]) : 150;
  const maxTokens = maxTokensArg ? Number(maxTokensArg.split('=')[1]) : 2000;
  const files = args.filter((a) => !a.startsWith('--'));

  if (files.length === 0) {
    console.error('Usage: node context_lint.mjs <file...> [--json] [--max-lines=150] [--max-tokens=2000]');
    process.exit(2);
  }

  const results = files.map((f) => lintContextFile(fs.readFileSync(f, 'utf8'), f, { maxLines, maxTokens }));
  const allOk = results.every((r) => r.ok);

  if (jsonMode) {
    console.log(JSON.stringify({ ok: allOk, results }, null, 2));
  } else {
    for (const r of results) {
      console.log(`${r.file}: ${r.lines} lines, ~${r.estimatedTokens} tokens (${r.findings.length} findings)`);
      for (const f of r.findings) {
        console.log(`  [${f.severity.toUpperCase()} ${f.code}]${f.line ? ' L' + f.line : ''} ${f.message}`);
      }
    }
  }
  process.exit(allOk ? 0 : 1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
