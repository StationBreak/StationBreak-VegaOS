# Agent instructions

Follow [CLAUDE.md](CLAUDE.md). That file is the project guide for coding agents. [CONVENTIONS.md](CONVENTIONS.md) still applies to every change.

Ponytail (`ponytail@ponytail`) is enabled for Claude Code in `.claude/settings.json`. Its rules ship with the plugin and are not copied here.

## Model routing and session hygiene
- The orchestrator (opus) plans, delegates and reviews. It does not edit code directly.
- Every Task/subagent spawn sets an explicit model. Never inherit.
  - haiku: read-only work (search, grep, file reading, log and CI triage, summaries).
  - sonnet: writing code, tests and docs, normal PR work.
  - opus: only when the issue is labeled `needs-opus`, or after a sonnet attempt failed twice.
- Mechanical edits (renames, string or format sweeps, boilerplate) go to aider/qwen when it is available.
- One issue per session, in its own git worktree (`git worktree add ../<repo>-<issue> -b issue-<n>`). Start a fresh session for the next issue instead of continuing a long one.
- Standing rules: merge only on green CI and an independent review (see "Review, merge and owner-only actions" in `CLAUDE.md`), and always work in your own worktree. They live here, so prompts don't need to repeat them.
