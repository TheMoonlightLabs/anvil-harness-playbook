---
name: harness-hygiene
description: Frontier agentic coding harness checklist & zero-dep CLI guards for surgical diffing, AGENTS.md context hygiene, and cold independent-critic loops.
---

# Harness Hygiene Skill (`@anvil`)

Use this skill before pushing multi-file changes, editing large (>120-line) source files, or launching parallel subagents.

## 1. Surgical Edit Discipline
- Never use `write` to overwrite an existing file >120 lines when only a subset of lines changed. Use `edit` (cuts output tokens by **94.6%–99.7%** and prevents lazy elision).
- Before pushing, run `patch_guard.mjs`:
  ```bash
  git diff | node tools/patch_guard.mjs --stdin
  ```
- Install `tools/pi_patch_guard_ext.mjs` via `install_pi_extension` to deterministically block accidental truncation and `// ... existing code ...` placeholders at `tool_call` time.

## 2. Context Hygiene (`AGENTS.md` / `MEMORY.md`)
- Keep `AGENTS.md` under 150 lines / 2,000 tokens. Only record facts the agent cannot discover by reading the repo.
- If you keep adding emphasis ("always remember", "never forget") to a markdown rule and the model still misses it, convert it into a deterministic hook or unit test.
- Audit with:
  ```bash
  node tools/context_lint.mjs AGENTS.md MEMORY.md
  ```

## 3. Multi-Agent Handoffs & Cold Critic Loops
- Never assign two parallel workers to the same file or overlapping directory prefixes. Validate your handoff manifest first:
  ```bash
  node tools/handoff_check.mjs handoff.json
  ```
- Before shipping any major release, Worker, or PR, invoke a **cold** `reviewer` subagent (fresh context, no worker chain-of-thought) to break self-review rationalization bias.

## Reference
- Full guides & tools: `https://github.com/TheMoonlightLabs/anvil-harness-playbook`
- Live Pages: `https://themoonlightlabs.github.io/anvil-harness-playbook/`
