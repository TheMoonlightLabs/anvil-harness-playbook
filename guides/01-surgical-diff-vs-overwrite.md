# 01 — Surgical Diff/Patch Editing vs Raw File Overwrites

> **Thesis:** Whole-file overwrites are an anti-pattern for any existing source file past trivial size. Most "the model broke my file" incidents are not reasoning failures—they are **Agent-Computer Interface (ACI)** failures caused by forcing an autoregressive decoder to re-emit hundreds of unchanged lines just to change five.

## Why Edit Format Is a First-Class Harness Decision

When an autonomous coding agent modifies a repository, the edit interface sits on the hottest path of the entire loop. Yet many harnesses still expose a single primitive: `write_file(path, full_contents)`. That design optimizes for harness author laziness at the direct expense of reliability, latency, and token economics.

Two bodies of empirical engineering work proved why the edit representation itself changes pass rates even when the underlying model stays fixed:

1. **Aider's Edit-Format Research:** Across successive benchmark suites, Paul Gauthier's Aider benchmarks compared five concrete edit formats:
   - **`whole`:** Re-emit the entire file. Simple to parse, catastrophic on large files due to output-token latency and lazy omissions.
   - **`diff` (SEARCH/REPLACE blocks):** Emit exact `<<<<<<< SEARCH` / `=======` / `>>>>>>> REPLACE` hunks anchored on literal source lines. Eliminates line-number arithmetic while touching only changed regions.
   - **`diff-fenced`:** Wraps SEARCH/REPLACE blocks inside fenced code blocks with the file path on the header line, improving parse reliability for models biased toward Markdown fencing.
   - **`udiff` (Unified Diff):** Standard `---`/`+++`/`@@` patches without requiring exact line-number headers (flexible hunk matching). Aider found `udiff` cut GPT-4 Turbo "lazy coding" sharply and lifted benchmark scores over `diff` on models trained heavily on git patches.
   - **Architect / Editor Split:** Separate *what* to change from *how* to patch. A frontier reasoning model acts as the **Architect**, producing a crisp prose/pseudo-diff specification, while a fast, cheap **Editor** model translates that plan into exact SEARCH/REPLACE or `udiff` blocks. Separation removes format-compliance overhead from deep reasoning.
2. **SWE-agent's Agent-Computer Interface (ACI):** Princeton's SWE-agent paper demonstrated that giving an LM a raw Linux shell and `cat`/`sed` underperforms a purpose-built ACI by double-digit percentage points on SWE-bench. A good ACI gives the agent windowed file viewing (e.g., 100-line slices with line numbers), targeted search, and a surgical edit command coupled to **immediate syntax/lint feedback** that rejects malformed edits before they ever hit disk.

## Architecture: Raw Overwrite vs Surgical Guarded Pipeline

```text
[ANTI-PATTERN: Raw Whole-File Overwrite]
  Model ──(re-emits 600 lines)──► write(path, full_text) ──► Disk
                                       │
                    No diff check ─────┴──► Silent truncation / "# ... existing code ..."

[FRONTIER HARNESS: Surgical Edit + Deterministic Pre-Apply Guard]
  Model (Architect/Coder)
     │
     ▼
  Surgical Edit (SEARCH/REPLACE or udiff)          Fallback write() on existing file
     │                                                        │
     │                                                        ▼
     │                                         ┌──────────────────────────────┐
     │                                         │  pi_patch_guard_ext.mjs      │
     │                                         │  (tool_call pre-write hook)  │
     │                                         │  • Blocks elision comments   │
     │                                         │  • Blocks >X% shrinkage      │
     │                                         └──────────────┬───────────────┘
     │                                                        │ allow only if safe
     ▼                                                        ▼
  Unique-Match Applier ──► Disk ──► git diff | patch_guard.mjs --stdin ──► Test Gate
                                         │
                              FAIL ◄─────┴──► Elision / conflict marker / truncation
```

## Four Concrete Failure Modes of Raw Overwrites

### 1. Lazy Elision (`# ... existing code ...`)
RLHF-tuned models are trained to be helpful and concise in chat. When asked to rewrite a 400-line file, the model frequently slips into conversational compression and emits placeholders:

```javascript
// ... existing helper functions unchanged ...
export function parseManifest(raw) {
  // fixed logic
}
// ... rest of file remains the same ...
```

Because `write()` succeeds with exit code `0`, the harness accepts the file. Hundreds of lines vanish silently. If those lines were secondary routes, CLI flags, or edge-case handlers outside the targeted unit test, the regression ships straight into `main`.

### 2. Token Cost & Latency Blowup Past 200 Lines
Output tokens typically cost **3× to 5× more** than input tokens and decode **5× to 10× slower** than prompt prefill. Consider a 500-line TypeScript module (~4,500 tokens) needing a 6-line bug fix across three debug iterations:
- **Whole-file overwrite:** `3 × 4,500 = 13,500` output tokens (~3–5 minutes of wall-clock decoding) just to alter 18 net lines.
- **Surgical SEARCH/REPLACE:** `3 × 180 = 540` output tokens (~10 seconds total) — a **25× reduction** in output tokens and latency.

Every wasted edit-test cycle burns context window, budget, and wall-clock time that should go toward running tests and independent code review.

### 3. Accidental Tail Truncation
When a whole-file rewrite approaches the model's `max_tokens` ceiling—or when long-range attention drifts near the bottom of a file—the output stops cleanly after a closing brace, silently dropping trailing exports, cleanup handlers, or module registration calls. Syntactically valid truncation is deadlier than a syntax error because parsers will not catch it.

### 4. Merge-Conflict Drift & Silent Clobbering
In multi-agent or human-plus-agent repositories, whole-file writes are blind snapshots. If another lane edited lines 40–60 while your agent regenerated the entire file from a stale read, `write()` silently reverts the peer's commit without even triggering a conflict. Worse, if the agent read a file containing unresolved git markers (`<<<<<<<`, `=======`, `>>>>>>>`), whole-file rewrites routinely re-emit or partially mangle those markers straight into committed source.

## Enforcing Deterministic Pre-Apply Validation

Do not rely on prompt instructions like *"NEVER omit existing code!"*—prompts are non-deterministic suggestions. Enforce patch integrity mechanically at **two boundaries**:

### Boundary 1: Live `tool_call` Guard Inside Pi (`tools/pi_patch_guard_ext.mjs`)
Install the Pi extension so raw `write` calls against existing non-trivial files are intercepted **before bytes hit disk**:

```text
install_pi_extension(name="patch_guard", path="tools/pi_patch_guard_ext.mjs")
```

When a model attempts `write` on an existing file instead of surgical `edit`, the extension inspects the incoming payload against the current on-disk file and blocks the call immediately if it detects lazy elision markers (`... existing code ...`, `rest of file unchanged`), unresolved merge-conflict markers, or severe unexplained line shrinkage. The blocked tool response tells the model exactly why it failed and steers it back to surgical `edit`.

### Boundary 2: Diff-Level Gate Before Commit / PR (`tools/patch_guard.mjs`)
Even when using `edit` or applying external patches, run every candidate diff through `tools/patch_guard.mjs` before running tests or opening a PR:

```bash
git diff | node tools/patch_guard.mjs --stdin
```

This catches elision placeholders introduced inside added hunks, accidental mass deletions (high deletion-to-addition shrinkage ratios on non-deleted files), and stray conflict markers across the entire working tree—returning a non-zero exit code suitable for CI, pre-commit hooks, or programmatic harness gates.

## Actionable Engineering Checklist

- [ ] **Default to surgical `edit`:** Reserve `write` strictly for brand-new files or full intentional rewrites under ~50 lines.
- [ ] **Require unique-anchor matching:** Reject any SEARCH/REPLACE hunk that matches 0 or >1 locations; never silently patch the "first occurrence."
- [ ] **Separate planning from patching on complex refactors:** Use an Architect pass (short plan listing exact files and symbols) followed by narrow surgical edits.
- [ ] **Install `tools/pi_patch_guard_ext.mjs`:** Block whole-file truncation and elision placeholders at `tool_call` time rather than discovering them during PR review.
- [ ] **Gate every commit/PR with `git diff | node tools/patch_guard.mjs --stdin`:** Treat non-zero exits as hard build failures.
- [ ] **Couple edits to immediate syntax/test verification:** Follow SWE-agent's ACI rule—surface parse errors or failing tests immediately after each edit batch before moving to the next file.
