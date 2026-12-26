#!/usr/bin/env node
/**
 * edit_format_bench.mjs — Quantitative benchmark comparing whole-file rewrites
 * vs surgical search/replace edits across realistic source file sizes.
 * Zero dependencies (Node.js 22+).
 */

function estimateTokens(str) {
  return Math.ceil(str.length / 4);
}

function generateFile(lineCount) {
  const lines = ['// Synthetic module for edit-format token & latency benchmark'];
  for (let i = 1; i < lineCount; i++) {
    lines.push(`export function handler_${i}(req, ctx) { return { id: ${i}, ok: Boolean(req && ctx) }; }`);
  }
  return lines.join('\n');
}

function runBenchmark() {
  const sizes = [50, 200, 500, 1000];
  const results = [];

  for (const lineCount of sizes) {
    const content = generateFile(lineCount);
    const targetIdx = Math.floor(lineCount / 2);
    const oldBlock = `export function handler_${targetIdx}(req, ctx) { return { id: ${targetIdx}, ok: Boolean(req && ctx) }; }`;
    const newBlock = `export function handler_${targetIdx}(req, ctx) { if (!req) return { id: ${targetIdx}, ok: false }; return { id: ${targetIdx}, ok: Boolean(ctx) }; }`;

    const wholePayload = content.replace(oldBlock, newBlock);
    const surgicalPayload = JSON.stringify({ oldText: oldBlock, newText: newBlock });

    const wholeTokens = estimateTokens(wholePayload);
    const surgicalTokens = estimateTokens(surgicalPayload);
    const savingsPct = Number((((wholeTokens - surgicalTokens) / wholeTokens) * 100).toFixed(1));

    results.push({
      lines: lineCount,
      whole_output_tokens: wholeTokens,
      surgical_output_tokens: surgicalTokens,
      token_savings_pct: savingsPct,
      elision_risk: lineCount >= 200 ? 'HIGH' : 'LOW',
    });
  }

  return results;
}

const results = runBenchmark();
if (process.argv.includes('--json')) {
  console.log(JSON.stringify({ benchmark: 'whole_vs_surgical_edit', results }, null, 2));
} else {
  console.log('| File Lines | Whole-File Tokens | Surgical Edit Tokens | Output Savings | Elision Risk |');
  console.log('|---:|---:|---:|---:|---|');
  for (const r of results) {
    console.log(`| ${r.lines} | ${r.whole_output_tokens} | ${r.surgical_output_tokens} | **${r.token_savings_pct}%** | ${r.elision_risk} |`);
  }
}
