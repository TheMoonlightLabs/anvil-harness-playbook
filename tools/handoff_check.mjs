#!/usr/bin/env node
/**
 * handoff_check.mjs — Zero-dependency validator for multi-agent parallel handoff manifests.
 * Enforces disjoint file ownership across parallel lanes, base_ref pinning,
 * explicit verify_cmd, and non-empty acceptance criteria.
 */
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

function normalizePath(p) {
  return String(p || '').replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '');
}

function pathsOverlap(a, b) {
  const na = normalizePath(a);
  const nb = normalizePath(b);
  if (!na || !nb) return false;
  return na === nb || na.startsWith(nb + '/') || nb.startsWith(na + '/');
}

export function validateHandoff(manifest) {
  const errors = [];
  if (!manifest || typeof manifest !== 'object') {
    return { ok: false, errors: ['Manifest must be a JSON object.'] };
  }

  if (!manifest.goal || typeof manifest.goal !== 'string') errors.push('Missing string field: goal');
  if (!manifest.base_ref || typeof manifest.base_ref !== 'string') errors.push('Missing string field: base_ref');
  if (!manifest.verify_cmd || typeof manifest.verify_cmd !== 'string') errors.push('Missing string field: verify_cmd');

  if (!Array.isArray(manifest.lanes) || manifest.lanes.length === 0) {
    errors.push('Manifest must include a non-empty lanes array.');
    return { ok: false, errors };
  }

  const seenIds = new Set();
  for (const lane of manifest.lanes) {
    if (!lane.id) errors.push('Lane missing id.');
    else if (seenIds.has(lane.id)) errors.push(`Duplicate lane id: ${lane.id}`);
    else seenIds.add(lane.id);

    if (!lane.agent) errors.push(`Lane ${lane.id || '?'} missing agent.`);
    if (!Array.isArray(lane.owned_paths) || lane.owned_paths.length === 0) {
      errors.push(`Lane ${lane.id || '?'} must declare non-empty owned_paths.`);
    }
    if (!Array.isArray(lane.acceptance_criteria) || lane.acceptance_criteria.length === 0) {
      errors.push(`Lane ${lane.id || '?'} must declare non-empty acceptance_criteria.`);
    }
  }

  // Pairwise disjointness check across parallel lanes
  for (let i = 0; i < manifest.lanes.length; i++) {
    for (let j = i + 1; j < manifest.lanes.length; j++) {
      const la = manifest.lanes[i];
      const lb = manifest.lanes[j];
      for (const pa of la.owned_paths || []) {
        for (const pb of lb.owned_paths || []) {
          if (pathsOverlap(pa, pb)) {
            errors.push(`Ownership collision between lanes "${la.id}" (${pa}) and "${lb.id}" (${pb}).`);
          }
        }
      }
    }
  }

  return { ok: errors.length === 0, laneCount: manifest.lanes.length, errors };
}

function main() {
  const args = process.argv.slice(2);
  const jsonMode = args.includes('--json');
  const file = args.find((a) => !a.startsWith('--'));
  if (!file) {
    console.error('Usage: node handoff_check.mjs <handoff.json> [--json]');
    process.exit(2);
  }

  const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
  const result = validateHandoff(manifest);

  if (jsonMode) {
    console.log(JSON.stringify(result, null, 2));
  } else if (result.ok) {
    console.log(`handoff_check: OK (${result.laneCount} disjoint lanes)`);
  } else {
    for (const err of result.errors) console.error(`ERROR: ${err}`);
  }
  process.exit(result.ok ? 0 : 1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
