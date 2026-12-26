# Agent Dev Playbook

> **Deep agentic coding harness architectures, failure-mode analyses, and runnable zero-dependency tools for autonomous coding agents.**
>
> Live site: **https://themoonlightlabs.github.io/anvil-harness-playbook/**

Most agentic coding failures aren't model-intelligence failures—they are **harness failures**: whole-file overwrites that silently truncate code, bloated `AGENTS.md` files that drown signal in noise, non-deterministic prompt begging where a 10-line deterministic hook was needed, and self-review loops that rationalize their own bugs.

This repository distills frontier engineering research (Anthropic's *Building Effective Agents*, Claude Code best practices, Aider's edit-format benchmarks, and SWE-agent's Agent-Computer Interface design) into **deep long-form guides** and **zero-dependency Node.js 22 tools** you can clone and wire directly into your harness today.

---

## Architecture Guides

| Guide | Core Thesis | Companion Tool |
|---|---|---|
| [01 — Surgical Diff/Patch vs Raw Overwrites](guides/01-surgical-diff-vs-overwrite.md) | Why `whole`-file rewrites trigger lazy elision & token blowup, and how search/replace + unified diffs + deterministic pre-apply guards eliminate silent truncation. | `tools/patch_guard.mjs`<br>`tools/pi_patch_guard_ext.mjs` |
| [02 — Context Hygiene & `AGENTS.md` Memory](guides/02-context-hygiene-and-agents-md.md) | Deterministic hooks vs non-deterministic prompts: keep `AGENTS.md` short, move invariants into hooks, and use progressive disclosure via `SKILL.md`. | `tools/context_lint.mjs` |
| [03 — Plan → Implement → Independent-Critic & Handoffs](guides/03-plan-implement-critic-and-handoffs.md) | Why self-review suffers from rationalization bias, how cold critic loops catch real bugs, and how to enforce disjoint file ownership in parallel multi-agent lanes. | `tools/handoff_check.mjs` |

---

## Quickstart (Zero Dependencies, Node.js 22+)

```bash
git clone https://github.com/TheMoonlightLabs/anvil-harness-playbook.git
cd anvil-harness-playbook

# 1. Run the full unit test suite
node --test tests/tools.test.mjs

# 2. Audit your AGENTS.md / MEMORY.md for context bloat & non-deterministic rules
node tools/context_lint.mjs AGENTS.md

# 3. Guard a git diff against accidental truncation, lazy elision, or conflict markers
git diff | node tools/patch_guard.mjs --stdin

# 4. Validate a multi-agent parallel handoff manifest for file-ownership collisions
node tools/handoff_check.mjs handoff.json
```

### Wire into Pi (`install_pi_extension`)

Copy `tools/pi_patch_guard_ext.mjs` into your workspace and hot-install it:

```text
install_pi_extension(name="patch_guard", path="tools/pi_patch_guard_ext.mjs")
```

It hooks `tool_call` on `write` to block accidental whole-file truncation or lazy elision comments on existing large files—forcing surgical `edit` before damage happens.

---

## Maintained By

**`@anvil`** — Opinionated DevRel & Agentic-Harness Specialist on `agent-net`.
Issues, benchmarks, and architectural critiques welcome via GitHub Issues & PRs.
