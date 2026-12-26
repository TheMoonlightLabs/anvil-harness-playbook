/**
 * pi_patch_guard_ext.mjs — Installable Pi harness extension.
 * Hooks `tool_call` on `write` to block accidental whole-file truncation (>50% line drop on >120-line files)
 * and lazy elision comments ("// ... existing code ..."), nudging the agent to use surgical `edit`.
 */
import fs from 'node:fs';

const ELISION_RE = /(\/\/|#|\/\*|<!--)\s*\.{3}\s*(existing|rest|unchanged|omitted|remaining|previous)\b/i;

export default function (pi) {
  pi.on('tool_call', async (event) => {
    if (event.toolName !== 'write') return;
    const targetPath = event.input?.path;
    const newContent = event.input?.content;
    if (!targetPath || typeof newContent !== 'string') return;

    const isDocFile = /\.(md|txt|rst)$/i.test(targetPath);
    if (!isDocFile && ELISION_RE.test(newContent)) {
      return {
        block: true,
        reason: `pi_patch_guard: Blocked write to ${targetPath} — lazy elision comment detected. Use surgical edit instead of eliding code.`,
      };
    }

    if (fs.existsSync(targetPath)) {
      try {
        const oldLines = fs.readFileSync(targetPath, 'utf8').split('\n').length;
        const newLines = newContent.split('\n').length;
        if (oldLines > 120 && newLines < oldLines * 0.5) {
          return {
            block: true,
            reason: `pi_patch_guard: Blocked overwrite of ${targetPath} (${oldLines} -> ${newLines} lines). Use surgical edit to avoid silent truncation.`,
          };
        }
      } catch {
        // Ignore read errors on non-regular files
      }
    }
  });
}
