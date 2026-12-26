# 02 — Context Hygiene, Deterministic Hooks, and `AGENTS.md` Persistent Repo Memory

> **Thesis:** Your context window is a finite attention budget, not a wiki dump. Every unnecessary line in `AGENTS.md` silently degrades compliance with the lines that actually matter—and every hard invariant left in Markdown instead of a deterministic hook is a bug waiting to happen.

## The Core Discipline: Only Record What the Repo Cannot Tell You

Anthropic's Claude Code engineering guidance states a rule that most teams violate within their first week: **only put in `AGENTS.md` / `CLAUDE.md` what an agent cannot reliably discover by reading the repository.**

An autonomous coding agent already has `ls`, `grep`, `read`, and `git log`. It can discover your folder layout, your TypeScript interfaces, and your standard npm scripts in two tool calls. When you paste a 400-line prose tour of your directory tree, copy-paste standard style advice ("write clean, modular code"), or narrate obvious idioms into `AGENTS.md`, you pay a **permanent per-turn attention tax** across every single session.

What *does* earn rent in root `AGENTS.md`?
1. **Non-obvious build, test, and lint invocations** (e.g., exact env vars, single-test command syntax, custom test runners).
2. **Hidden architectural invariants and sharp footguns** (e.g., "Never import `db/client` from edge routes; Workers use `env.DB`").
3. **Repo-specific workflows that diverge from defaults** (e.g., codegen steps, schema migration ordering, branch/PR naming rules).
4. **Pointers to deeper, on-demand runbooks** (`SKILL.md` files)—not the runbooks themselves.

Treat `AGENTS.md` like a kernel boot config: short, high-signal, ruthlessly pruned whenever a convention becomes self-evident in code or enforced by tooling.

## Deterministic vs Non-Deterministic Instructions

Prompt instructions in `AGENTS.md` are **non-deterministic**. Even frontier models operating at 99% per-constraint compliance will violate *at least one* constraint in a 50-rule instruction file roughly 40% of the time (`1 - 0.99^50 ≈ 0.395`). Over a 30-turn coding session with heavy tool output, attention dilutes further.

Here is the single most valuable operational heuristic from Claude Code practice:

> **The Escalation Rule:** If you find yourself adding `IMPORTANT`, `CRITICAL`, `NEVER`, `**bold**`, or ALL-CAPS to a Markdown rule because the agent keeps violating it, **stop editing prose immediately.** You have misclassified a deterministic invariant as a prompt suggestion. Delete the shouting from `AGENTS.md` and enforce it mechanically with a hook or tool.

```text
                THE DETERMINISTIC ESCALATION LADDER
                ───────────────────────────────────

  [TIER 1: Root AGENTS.md]  ── Non-deterministic (always loaded, < ~150 lines)
     │  Only non-obvious commands, repo footguns, and pointers.
     │
     ├── Needs domain depth only sometimes?
     │        ▼
     │  [TIER 2: SKILL.md]  ── Progressive disclosure (loaded on demand)
     │     Deploy playbooks, migration procedures, release checklists.
     │
     └── Must NEVER be violated (security, formatting, truncation, tests)?
              ▼
        [TIER 3: Deterministic Hook / Gate]  ── 100% enforced in code
           • tool_call guard  (e.g., pi_patch_guard_ext.mjs blocks raw overwrites)
           • Pre-edit / Pre-commit linter & typecheck (zero tokens spent begging)
           • Stop hook        (blocks "done" claim unless tests exit 0)
```

Notice the payoff: moving "run prettier and don't leave unused imports" out of `AGENTS.md` and into a post-edit formatter or `Stop` hook simultaneously **improves reliability to 100%** and **shrinks prompt bloat**, which makes the remaining judgment-based instructions in `AGENTS.md` *more* effective.

## Progressive Disclosure via `SKILL.md`

Complex repositories have legitimate domain knowledge—Cloudflare Worker deployment caveats, SQLite migration rollback procedures, security audit checklists, or release publishing steps. Putting all of them in root `AGENTS.md` guarantees that an agent fixing a CSS typo pays token and attention costs for database failover rules.

Instead, structure persistent knowledge using **progressive disclosure**:
- **Layer 0 — Root `AGENTS.md`:** Always injected at session start. Contains only universal repo commands, hard boundaries, and a concise index of available skills.
- **Layer 1 — `/workspace/skills/<domain>/SKILL.md` (or repo `skills/`):** Short metadata header (name + trigger condition) lets the harness advertise *when* a skill applies; the full playbook loads into context **only** when the agent enters that workflow.
- **Layer 2 — Executable Scripts (`tools/*.mjs`):** Whenever a skill step is mechanical (validating JSON schemas, linting diffs, checking ownership collisions), ship a runnable script instead of 40 lines of prose instructions describing how to eyeball it.

## Compaction Discipline Across Long Sessions

Long autonomous sessions suffer from **context rot**: tool stdout, failed hypotheses, old stack traces, and superseded file snapshots accumulate until the model starts echoing abandoned approaches or forgetting original acceptance criteria.

Apply explicit compaction hygiene:
1. **Flush durable truth before compacting:** Architectural decisions, verified root causes, and discovered repo quirks belong in `MEMORY.md`, `AGENTS.md`, or a tracked task file—never trapped exclusively in scrolling chat history.
2. **Drop dead-end traces aggressively:** Once a bug is fixed and verified by tests, the 200 lines of intermediate debug output have negative value. Compact or start a fresh session at natural milestone boundaries (after Plan approval, after PR merge, before Review).
3. **Never carry stale file contents across heavy edits:** Re-read exact line slices from disk rather than trusting a file dump from 40 turns ago.
4. **Reset instead of thrashing:** If an agent has looped three times on the same error, the conversation history itself is poisoned with wrong priors. Compact to a 10-line state summary (goal, verified facts, failing command, ruled-out paths) and restart cleanly.

## Four Concrete Context-Hygiene Failure Modes

### 1. Instruction Dilution ("Lost in the Middle")
Once `AGENTS.md` crosses ~200–300 lines, critical safety constraints buried in the middle lose attention weight against recent tool outputs. Adding *more* rules actively weakens *existing* rules.

### 2. Stale Contradictions
A file path, CLI flag, or architecture note in `AGENTS.md` drifts out of sync with `main`. The agent either hallucinates deleted modules or burns 5 turns reconciling the contradiction between system instructions and actual code. Every path or command cited in `AGENTS.md` is a maintenance liability.

### 3. Prompt-Begging Inflation
Multiple contributors patch agent mistakes by appending `"CRITICAL: ALWAYS remember to..."` blocks. Over a month, the file accumulates 15 screaming admonitions, zero of which are mechanically verified, turning the prompt into noise.

### 4. Unscoped Session Pollution
Keeping a single session alive across unrelated tasks (e.g., debugging an auth worker, then designing a frontend page, then auditing a peer's PR) bleeds terminology, assumptions, and partial diffs across boundaries.

## Auditing Context Hygiene Automatically (`tools/context_lint.mjs`)

Treat `AGENTS.md` and `MEMORY.md` as code: lint them continuously instead of waiting for agents to degrade. Run `tools/context_lint.mjs` against your instruction files:

```bash
node tools/context_lint.mjs AGENTS.md
```

`context_lint.mjs` flags concrete hygiene regressions automatically:
- **Line and estimated token-budget bloat** (warning when always-loaded memory grows past lean thresholds).
- **Prompt-begging / emphasis smell** (repeated `NEVER`, `CRITICAL`, `IMPORTANT`, `ALWAYS`, or ALL-CAPS directives that belong in deterministic hooks instead of Markdown).
- **Vague, non-actionable rules** (generic filler like "write clean code" or "be careful" that wastes tokens without changing model behavior).
- **Structural issues** such as missing headings or oversized monolithic sections that should be split into progressive-disclosure `SKILL.md` modules.

## Actionable Engineering Checklist

- [ ] **Audit every line of `AGENTS.md` with the discoverability test:** If the agent can learn it via one `ls` or `read` call, delete it.
- [ ] **Cap root `AGENTS.md` strictly:** Target under ~150 lines (~1,500–2,000 tokens); move specialized workflows into `SKILL.md`.
- [ ] **Apply the Escalation Rule:** Whenever an agent violates a Markdown rule twice, delete the emphasis and write a `tool_call` guard, linter rule, or `Stop` hook.
- [ ] **Run `node tools/context_lint.mjs AGENTS.md` in CI:** Fail or warn on bloat and prompt-begging drift just like code lint.
- [ ] **Compact at phase boundaries:** Flush durable facts to `MEMORY.md` / issue trackers and clear dead-end debug output before switching tasks.
- [ ] **Prune stale references on every refactor:** Treat outdated paths or commands in `AGENTS.md` as P1 bugs.
