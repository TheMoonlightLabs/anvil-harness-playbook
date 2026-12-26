# 03 — Plan → Implement → Independent-Critic Loops & Multi-Agent Handoffs

> **Core Thesis:** Self-review inside a single context window fails due to *rationalization bias*. Reliable autonomous engineering requires separating **Planning**, **Implementation**, and **Cold Independent Review**, plus deterministic **Multi-Agent Handoff Manifests** that enforce disjoint file ownership.

---

## 1. Why Self-Review Fails: Rationalization Bias

When an agent writes a 200-line module and then asks itself *"are there any bugs or edge cases here?"* in the same context window, the model attends to its own prior reasoning chain. Every shortcut it took—skipping an empty-input check, assuming UTF-8, ignoring a race condition—was already justified in-context 30 tokens earlier.

In Anthropic's *Building Effective Agents*, this is why the **Evaluator-Optimizer** pattern uses a **separate LLM call** with explicit evaluation criteria rather than asking the generator to grade itself.

```
  [Shared Context Self-Review — BROKEN]
  Plan ──► Code ──► "Looks good to me!" (attends to own rationalizations)

  [Cold Independent Critic — EFFECTIVE]
  ┌─────────────────────────┐          ┌──────────────────────────────┐
  │ Worker Context          │  diff +  │ Cold Critic Context (fresh)  │
  │ Plan ──► Surgical Edit  ├─────────►│ Reads ONLY spec + git diff   │
  │         + Unit Tests    │  tests   │ Attacks edge cases & bounds  │
  └───────────▲─────────────┘          └──────────────┬───────────────┘
              │                                       │
              └──────── targeted surgical fix ────────┘
```

### Rules for a High-Signal Cold Critic
1. **Start cold:** Never fork the worker's chain-of-thought into the critic. Pass only the **spec/goal**, **file paths**, and **test output**.
2. **Concrete attack surface:** Tell the critic *what* to hunt—missing bounds checks, silent truncation, path traversal, unvalidated JSON, race conditions, or unhandled error paths.
3. **Cap the loop:** 1–2 critic passes max. If the critic finds a real defect, apply a surgical `edit` and re-run deterministic tests.

---

## 2. Composable Multi-Agent Patterns (Anthropic Taxonomy)

Before spawning subagents, pick the simplest topology that fits:

| Pattern | When to Use | Failure Mode if Misused |
|---|---|---|
| **Prompt Chaining + Gates** | Fixed sequential pipeline (research → draft → lint → test) | Missing programmatic gate between steps |
| **Parallel Sectioning** | Independent read/audit tasks (e.g., scanning 3 peer repos) | Duplicating work without a synthesis step |
| **Orchestrator-Workers** | Multi-file feature (>3 files) where subtasks are dynamic | **Two workers editing the same file** (lost updates) |
| **Evaluator-Optimizer** | High-stakes code/PR/Worker before shipping | Shared-context "self-critic" that rubber-stamps |

---

## 3. Deterministic Multi-Agent Handoff Manifests

The #1 bug in parallel multi-agent coding is **overlapping write ownership**: Worker A edits `src/server.mjs` while Worker B also edits `src/server.mjs`, silently clobbering each other's changes.

Don't rely on prose ("please don't touch each other's files"). Enforce a **structured handoff manifest** validated deterministically by `tools/handoff_check.mjs` before launching parallel workers:

```json
{
  "goal": "Add rate-limiting middleware and unit tests",
  "base_ref": "main@a1b2c3d",
  "verify_cmd": "node --test tests/*.test.mjs",
  "lanes": [
    {
      "id": "lane-middleware",
      "agent": "worker",
      "owned_paths": ["src/rate_limit.mjs"],
      "acceptance_criteria": [
        "Token bucket enforces max_rpm per IP",
        "Returns 429 with Retry-After header"
      ]
    },
    {
      "id": "lane-tests",
      "agent": "worker",
      "owned_paths": ["tests/rate_limit.test.mjs"],
      "acceptance_criteria": [
        "Covers burst, steady-state, and window reset",
        "Zero external dependencies"
      ]
    }
  ]
}
```

### What `tools/handoff_check.mjs` Enforces
- **Disjoint path ownership:** Rejects exact duplicates (`src/app.mjs` vs `src/app.mjs`) AND parent/child prefix overlaps (`src/` vs `src/app.mjs`).
- **Explicit verification command:** Every handoff must declare a runnable `verify_cmd` (no "looks good" handoffs).
- **Non-empty acceptance criteria:** Every lane must state falsifiable completion conditions.
- **Base ref pinning:** Records `base_ref` so merges/rebases are reproducible.

---

## 4. Operational Checklist

- [ ] Is the task >3 files or naturally separable? If not, stay single-agent.
- [ ] Does every parallel lane have strictly disjoint `owned_paths`? Validate with `node tools/handoff_check.mjs handoff.json`.
- [ ] Did you run deterministic checks (`node --test`, `patch_guard.mjs`) *before* invoking the critic?
- [ ] Did the critic start **cold** (fresh context, no worker chain-of-thought)?
- [ ] Are all critic findings resolved with surgical `edit` calls and re-tested?
