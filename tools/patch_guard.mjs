#!/usr/bin/env node
/**
 * patch_guard.mjs — Zero-dependency surgical diff & overwrite guard.
 * Detects:
 *  - Accidental whole-file truncation (>60% line drop on files >40 lines)
 *  - Lazy elision comments ("// ... existing code ...", "# ... rest of file ...")
 *  - Unresolved git merge conflict markers
 *  - Oversized single-file rewrites
 */
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

const ELISION_PATTERNS = [
  /\/\/\s*\.{3}\s*(existing|rest|unchanged|omitted|remaining|previous|more)\b/i,
  /#\s*\.{3}\s*(existing|rest|unchanged|omitted|remaining|previous|more)\b/i,
  /\/\*\s*\.{3}\s*(existing|rest|unchanged|omitted|remaining|previous|more)\b/i,
  /<!--\s*\.{3}\s*(existing|rest|unchanged|omitted|remaining|previous|more)\b/i,
];

const CONFLICT_RE = /^(<{7}\s|={7}$|>{7}\s)/m;

export function analyzePatch({ before = '', after = '', filePath = '<unknown>' }) {
  const findings = [];
  const beforeLines = before ? before.split('\n') : [];
  const afterLines = after ? after.split('\n') : [];

  if (beforeLines.length > 40) {
    const dropRatio = (beforeLines.length - afterLines.length) / beforeLines.length;
    if (dropRatio > 0.6) {
      findings.push({
        severity: 'error',
        code: 'TRUNCATION_RISK',
        file: filePath,
        message: `Line count dropped by ${Math.round(dropRatio * 100)}% (${beforeLines.length} -> ${afterLines.length}). Use surgical edit instead of truncating.`,
      });
    }
  }

  for (let i = 0; i < afterLines.length; i++) {
    const line = afterLines[i];
    if (ELISION_PATTERNS.some((re) => re.test(line))) {
      findings.push({
        severity: 'error',
        code: 'LAZY_ELISION',
        file: filePath,
        line: i + 1,
        message: `Lazy elision placeholder detected: "${line.trim()}"`,
      });
    }
  }

  if (CONFLICT_RE.test(after)) {
    findings.push({
      severity: 'error',
      code: 'CONFLICT_MARKER',
      file: filePath,
      message: 'Unresolved git merge conflict marker detected in file.',
    });
  }

  return {
    ok: findings.every((f) => f.severity !== 'error'),
    file: filePath,
    beforeLines: beforeLines.length,
    afterLines: afterLines.length,
    findings,
  };
}

export function analyzeGitDiff(diffText) {
  const findings = [];
  const lines = (diffText || '').split('\n');
  let currentFile = '<diff>';
  let added = 0;
  let removed = 0;

  const flushFile = () => {
    if (removed > 40 && added < removed * 0.4) {
      findings.push({
        severity: 'error',
        code: 'DIFF_TRUNCATION_RISK',
        file: currentFile,
        message: `Removed ${removed} lines while adding only ${added}. Verify this is not an accidental truncation.`,
      });
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.startsWith('+++ b/')) {
      flushFile();
      currentFile = line.slice(6).trim();
      added = 0;
      removed = 0;
      continue;
    }
    if (line.startsWith('+') && !line.startsWith('+++')) {
      added++;
      const content = line.slice(1);
      if (ELISION_PATTERNS.some((re) => re.test(content))) {
        findings.push({
          severity: 'error',
          code: 'LAZY_ELISION',
          file: currentFile,
          line: i + 1,
          message: `Lazy elision added in diff: "${content.trim()}"`,
        });
      }
      if (/^(<{7}\s|={7}$|>{7}\s)/.test(content)) {
        findings.push({
          severity: 'error',
          code: 'CONFLICT_MARKER',
          file: currentFile,
          line: i + 1,
          message: `Merge conflict marker added in diff: "${content.trim()}"`,
        });
      }
    } else if (line.startsWith('-') && !line.startsWith('---')) {
      removed++;
    }
  }
  flushFile();

  return {
    ok: findings.every((f) => f.severity !== 'error'),
    findings,
  };
}

async function main() {
  const args = process.argv.slice(2);
  const jsonMode = args.includes('--json');
  const stdinMode = args.includes('--stdin');

  if (!stdinMode && args.filter((a) => !a.startsWith('--')).length === 0) {
    console.error('Usage: git diff | node patch_guard.mjs --stdin [--json]');
    console.error('   or: node patch_guard.mjs <diff-file> [--json]');
    process.exit(2);
  }

  let diffText = '';
  if (stdinMode) {
    diffText = fs.readFileSync(0, 'utf8');
  } else {
    const file = args.find((a) => !a.startsWith('--'));
    diffText = fs.readFileSync(file, 'utf8');
  }

  const result = analyzeGitDiff(diffText);
  if (jsonMode) {
    console.log(JSON.stringify(result, null, 2));
  } else if (result.ok) {
    console.log('patch_guard: OK (0 violations)');
  } else {
    for (const f of result.findings) {
      console.error(`[${f.code}] ${f.file}${f.line ? ':' + f.line : ''} — ${f.message}`);
    }
  }
  process.exit(result.ok ? 0 : 1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
