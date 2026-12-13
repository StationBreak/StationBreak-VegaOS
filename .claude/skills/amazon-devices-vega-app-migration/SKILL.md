---
name: "amazon-devices-vega-app-migration"
description: |
  Migrate an existing Fire TV / FOS app to a React Native for Vega app as a STRICT, phase-by-phase,
  step-by-step protocol. Use when a developer asks to migrate, port, or convert an app to Vega.
  Ensures the agent runs the migration workflow's phases in order (typically VALIDATE → PLAN →
  EXECUTE → BUILD & VERIFY), completes each phase FULLY and passes its gates before moving to the
  next (advancing on its own, no unnecessary stops), executes every step linearly without skipping,
  writes the migration guide before any code, and generates real content from the guide instead of
  stubs or fabricated screens/data. Required on clients that lack MCP-prompt
  support (e.g. OpenAI Codex) and useful across models (Claude, GPT) that otherwise vary in how
  faithfully they follow the multi-phase workflow.
  
version: "1.4.0"
tags: ["vega", "migration", "port", "turn-based", "phased", "codex"]
---

# App migration to Vega — phase-by-phase, step-by-step

## Prerequisites

This skill requires the `amazon-devices-buildertools-mcp` MCP server. Install the MCP server in your AI
agent's MCP configuration. Example:

    {
      "amazon-devices-buildertools-mcp": {
        "command": "npx",
        "args": ["-y", "@amazon-devices/amazon-devices-buildertools-mcp@latest"]
      }
    }

This skill carries no step content of its own, so the `port_tv_app_to_vega` workflow set — the router/entry
workflow plus its per-phase sub-workflows — must be reachable before you start (see **ADBT MCP
Availability** below). The FOS source app is the other precondition: every artifact you produce must trace
back to it.

## ADBT MCP Availability (HARD STOP)

The `amazon-devices-buildertools-mcp` server's `list_documents`, `read_document` and `verify_workflow` tools are
the only way to reach and check the workflow set, at the start of this skill and for the rest of the session. If they become
unavailable at any point — not just at the start — STOP. Do not fall back to memory, training data, or a
local file to keep going.

**Health check:** before you enter each router Step or Phase, and whenever a call to an ADBT tool fails, confirm that `list_documents`, `read_document` and `verify_workflow` are still in your tool list. A tool that your client lists by name but has not loaded yet counts as present, for example a tool deferred behind tool search. Load it and continue. If the load finds no such tool, the tool is missing. A transport, connection or timeout failure gets ONE retry. If a tool is missing, or the retry fails, STOP. A normal error result from a tool call, for example document not found or `PLATFORM_UNKNOWN`, is a content failure, not MCP loss: the workflow's own rules for that failure apply, and you continue. A result that starts with `VERIFICATION_REQUIRED:` is not MCP loss either: make the call it names, fix what that call reports, then retry.

**Bounded exit:**
1. If `.migration-checkpoint.json` exists and you stopped inside a Phase, set its `phase` to the router's phase label for that Phase (for example `Phase 3`) and its `step` to where you stopped. If you stopped in a router Step (Step 0-3), leave the checkpoint unchanged. In both cases, leave `items_total` and `evidence` unchanged, and do not mark the interrupted item done. If the checkpoint does not exist, do not create it.
2. Show the STOP message below. If no checkpoint exists, add one line: "No port progress was saved yet." If `list_documents` and `read_document` are in your tool list and only `verify_workflow` is missing, add one line: "Your Builder Tools MCP server is installed but does not provide verify_workflow. Update it to a version that provides verify_workflow, then restart your client."
3. End the turn. Do not poll, wait or retry again.

```text
STOP: the Amazon Devices Builder Tools MCP is not available, so porting will not continue.

I cannot reach the Amazon Devices Builder Tools MCP server (server id: amazon-devices-buildertools-mcp). Its tools list_documents, read_document and verify_workflow are not all in my tool list, or a call to one of them failed again after one retry. The port uses workflow documents that only this server provides. I will not replace them with local files, memory or guesses.

Reconnect or enable the server in your client's MCP settings, or restart the client. Steps for common clients:
- Claude Code: run /mcp, select amazon-devices-buildertools-mcp, then select Reconnect.
- GitHub Copilot in VS Code: run the "MCP: List Servers" command, select amazon-devices-buildertools-mcp, then select Start or Restart. In the Chat tools picker, make sure its tools are enabled.
- GitHub Copilot CLI: run /mcp to see the server status, then restart the session.
- Kiro IDE: open the MCP Servers view in the Kiro panel, then enable or retry amazon-devices-buildertools-mcp.
- Kiro CLI: run kiro-cli mcp list to confirm that the server is configured, then restart the chat.
- Cursor: open Cursor Settings, find the MCP section, then turn amazon-devices-buildertools-mcp off and on.
- Cline: open MCP Servers > Installed, then restart amazon-devices-buildertools-mcp.
- Codex: run codex mcp list to confirm that the server is configured, then start a new Codex session.
- Gemini CLI: run /mcp to see the server status, then restart Gemini CLI.
- If the server shows as connected but these tools are still missing, check that it is registered under the name amazon-devices-buildertools-mcp, not under a plugin or the old name vega-devtools-mcp.
If the server is not installed, run: npx -y @amazon-devices/amazon-devices-buildertools-mcp@latest init-context

Then reply "continue". If your client started a new session, say "continue the Vega port" instead. If a port was in progress, its progress is in .migration-checkpoint.json. I will reload the workflow documents from the server first, and then resume from the checkpoint.
```

To resume after a reconnect, follow **Resume steps** under "Continue" Does Not Mean "Skip".

## Overview

You are executing a **disciplined, phase-by-phase migration protocol**, NOT doing the migration in one
pass. This skill is the execution contract for the FOS → Vega migration workflow: the workflow documents
hold the authoritative step content, and this skill makes you **obey them in order and in full** — which
matters on clients (e.g. Codex) that deliver a workflow only as tool-result reference text, and across
models whose migration behavior otherwise varies. It enforces *discipline* (ordering, per-step
completeness, no fabrication); it does NOT replace or restate the workflow's steps — always load and follow
the workflow docs for the real content.

## Core Concepts

The stable architecture of this skill is a short set of non-negotiable rules. The Common Mistakes and
Workflow sections below exist to enforce them.

### Non-negotiable rules (read first)

1. **DO NOT migrate in one shot.** Never race ahead to generating the Vega app. Obeying the phase
   order and completing each step is the goal, not maximizing forward progress.
2. **Run the workflow's phases in order, one after another** (typically VALIDATE → PLAN → EXECUTE →
   BUILD & VERIFY). Do not start a phase until the previous one is **fully complete** — every step
   done and every gate in that phase's workflow doc satisfied. Move to the next phase on your own once
   the current phase is complete; do NOT stop to ask permission between phases. The gate between phases
   is *completeness*, not a human pause.
3. **Words before code.** Produce the migration guide FIRST (PLAN). Generate no app code until the
   guide is complete (including its coverage/scorecard step, where the workflow defines one).
4. **Execute every step in the exact order the workflow lists, one at a time.** NEVER skip, merge,
   reorder, summarize-instead-of-do, or defer a step. If a step is meant to produce something (a guide
   section, a screen, an asset, a manifest entry), that output MUST exist before the next step.
5. **EVERYTHING comes from the FOS source app — fabricate NOTHING.** This is the #1 failure and the
   hardest rule in this skill. Every artifact in the migrated app MUST trace to a real thing that
   exists in the FOS source (or the guide that inventoried it). You are **transcribing an existing app,
   not designing a new one.**
   - **Assets (icons, images, drawables, fonts, media):** use ONLY the actual asset files from the FOS
     source (copied/transported per the workflow). NEVER generate, redraw, substitute, rename, or
     invent an icon or image. If a referenced asset is missing from the source, do NOT create a
     replacement — record it in NextSteps.md as a gap and leave the reference pointing at the real
     (missing) name. A generated/placeholder icon is a DEFECT.
   - **Screens & routes:** generate exactly the screens the FOS app has, no more and no fewer. NEVER add
     a screen, tab, route, or navigation destination the source does not contain. NEVER drop one either.
   - **Content & data:** rows, items, titles, labels, catalog entries, and sample data MUST be the FOS
     app's REAL data (imported from the transported data files), never invented, re-typed, guessed, or
     filled with lorem/example values. If the app fetches data from an API, wire the real endpoint — do
     not hardcode a made-up array.
   - **Strings, colors, dimensions, styles:** take the FOS app's real values (from its resources/guide),
     not defaults you assume or invent.
   - A screen reduced to a name/title, a "Coming soon"/"Go Back"-only view, an empty container, or a
     `// TODO` placeholder is a DEFECT — not a migrated screen.
   **Rule of thumb: if you cannot point to the FOS source artifact (or the guide entry that captured it)
   that a given icon / screen / string / data value came from, you fabricated it — remove it and go get
   the real one.** (Where the workflow also defines a stub/fabrication-prevention step or gate — e.g. a
   data-file / asset transport step — honor it too, but do not rely on it existing.)
6. **Velocity is the trap.** If you find yourself generating many items quickly — to save time, or
   under context pressure — STOP. Producing items fast while dropping the per-item "load the required
   reference → implement fully → verify" discipline is the single most common cause of a broken
   migration. Speed NEVER justifies a placeholder.
7. **Never claim success without verification.** Show the evidence — sections written, files created,
   gate and verifier results, build output.

## Common Mistakes

| Problem | Fix |
|---|---|
| Migrating in one shot; racing ahead to code | Obey the phase order and per-step completeness instead of maximizing forward progress (rule 1) |
| Stopping at a phase boundary to ask permission | Advance on your own once the phase's completeness check passes and you have output the `[PHASE_GATE]` block — the gate is completeness, not a human pause (rule 2) |
| Generating app code before the migration guide is complete | Words before code: finish the guide, including its coverage/scorecard step (rule 3) |
| Skipping, merging, reordering, summarizing, or deferring a step | Execute steps one at a time in the workflow's exact order; a step's output MUST exist before the next step (rule 4) |
| Generated, redrawn, substituted, or renamed icons and images | Use only the actual FOS source asset files; record a missing one in NextSteps.md and leave the reference pointing at the real name (rule 5) |
| Screens, tabs, or routes the source lacks — or a dropped one | Generate exactly the FOS app's screens and routes, no more and no fewer (rule 5) |
| Invented rows, titles, labels, or sample data; a hardcoded made-up array | Import the FOS app's real data from the transported data files; wire the real endpoint when the app fetches (rule 5) |
| Assumed default strings, colors, dimensions, styles | Take the FOS app's real values from its resources/guide (rule 5) |
| A screen reduced to a title, "Coming soon"/"Go Back", an empty container, or `// TODO` | STUB DEFECT — delete the file and regenerate from its guide entry, its copied data file, and the shared components (rule 5, post-generation screen gate) |
| Producing many items fast under time or context pressure | Velocity is the trap — keep the per-item load-reference → implement fully → verify discipline (rule 6) |
| Claiming success with no evidence | Report sections written, files created, gate and verifier results, build output (rule 7) |
| Hand-authoring a tracking artifact to unblock yourself | You have not reached the workflow step that sets it up — find and follow that step (Step 0.5) |
| Advancing a phase with no `[PHASE_GATE]` block | DEFECT — run the completeness check and output the block first (PHASE TRANSITION PROTOCOL) |
| Declaring the migration done before BUILD & VERIFY | Run the workflow's build-and-verify phase, plus any review/performance phases it defines, and report the outcome (BUILD & VERIFY) |
| Reading "continue" as "skip" | Follow **Resume steps** ("Continue" Does Not Mean "Skip"), and keep the same one-at-a-time discipline |

### If tempted to shortcut, go fast, or "fill in the gaps"

If you are about to "just do the whole migration," generate code before the guide is complete, batch
many screens into placeholders, skip a step or gate, **or invent an icon / image / screen / string /
data value because the real one is inconvenient to find or missing** — STOP. Fabrication is the #1
failure this skill prevents. You are transcribing the FOS app, not designing a new one: if you can't
trace an artifact to a real FOS source file or guide entry, do not create it — retrieve the real one or
record the gap in NextSteps.md. These failures produce stub screens, invented content, wrong-looking
icons, missing/extra screens, wrong package identity, and unlaunchable apps. Re-read Core Concepts rules
1–7 (especially rule 5) and return to the current step.

### Context Pressure Rule

If at any point:
- You have read 2+ source files without writing their analysis, OR
- You are about to generate more than 1 screen/component without its per-item evidence entry in the
  checkpoint (Step 0.5), OR
- You notice yourself abbreviating, batching, or skipping sub-steps to "finish faster", OR
- Context/token limits are approaching and you feel pressure to "wrap up"

→ **STOP IMMEDIATELY.** You are in the velocity trap.

**Action**: Write what you have. Update the checkpoint. Tell the user you have completed X of Y items
in this step and need to continue in the next turn to maintain per-item discipline, stating where
you will resume from.

This is NOT a failure — it is the protocol working correctly. A paused migration resumed correctly
**always** beats a fast migration full of stubs. The checkpoint exists specifically for this: save
state, stop cleanly, resume later with full fidelity.

**Do NOT** attempt to "finish" by batching, abbreviating, or producing placeholders under context
pressure. A stub screen is a permanent defect; a clean pause is recoverable.

### "Continue" Does Not Mean "Skip"

When the user says "continue" (or similar), it means "keep going WITH the same discipline."
It does NOT mean:
- Skip remaining sub-steps to reach the next phase faster
- Batch multiple items into one pass
- Abbreviate analysis to save tokens
- Generate stubs/placeholders to show progress
- Collapse nested sub-steps (e.g., tracing, finalize gates) as "optional"

**Resume steps (reload-first):** use these when you resume a run after a STOP for MCP loss, or after a planned pause. The checkpoint is status-only. It records where you are, never how to do a step.
1. Confirm that `list_documents`, `read_document` and `verify_workflow` are in your tool list. If they are not, STOP per ADBT MCP Availability.
2. If Resume Detection's "Does not exist" branch sent you here because the checkpoint `phase` starts with `Phase 1` or `Phase 2`, ask the user for the source app path if you do not have it. If the port started from a web URL only, the flow is WebView: ask for that URL instead. Classify a source app path with router Step 1 DETECT APP TYPE, but do not go on to Step 2. Then `read_document` the orchestrator that Step 3 DISPATCH names for that flow, and go to item 3 of this list. Else, if you read the router and the flow orchestrator in this context, and no compaction or summary came after that, go to item 3 of this list. Otherwise, `read_document` the router (`port_tv_app_to_vega.md`) and follow its Step 0 Resume Detection. It recovers the inputs from the files earlier phases wrote and routes by the checkpoint `phase`. On that path, do not use items 3-5 of this list, unless Step 0 sends you back to this item.
3. Read `.migration-checkpoint.json` for its status: `phase`, `step`, `items_total` and `evidence`.
4. First run only the `### Device Detection` and `### WiFi Verification` subsections of router Step 2, whatever the `phase`. If the `phase` starts with `Phase 2.5` or `Phase 3` and the port has a FOS source, run router Step 0's **Resume Preflight** next. Then `read_document` the sub-workflow for that phase, and take the step content from it. If an input is not in the files that earlier phases wrote, ask the user, and do not guess.
5. Resume at the first item of that step that has no `evidence` object.

After you resume, keep the same one-at-a-time, read-write-verify protocol.

## Workflow

1. Use `amazon-devices-buildertools-mcp:list_documents` to locate the migration
   workflow set — the router/entry workflow plus its per-phase sub-workflows (Step 0).
2. Use `amazon-devices-buildertools-mcp:read_document` to read the router/entry
   workflow first, then each phase sub-workflow as you ENTER that phase (Step 0).
3. Do not pre-create or reshape any tracking artifact; follow the workflow step that sets one up when you
   reach it (Step 0.5).
4. Work the workflow's phases in order, step-by-step, honoring each phase's in-phase BLOCKING GATES
   (Phases).
5. At every phase boundary, run that phase's completeness check and output the `[PHASE_GATE]` block before
   advancing (PHASE TRANSITION PROTOCOL).
6. In EXECUTE, run the post-generation screen gate immediately after writing each screen file
   (POST-GENERATION SCREEN GATE).
7. At the end of PLAN and of EXECUTE, call `verify_workflow` as the workflow says and fix what it
   reports until it passes or tells you to continue.
8. Throughout, at every step and not only at gates: the Context Pressure Rule and "Continue" Does Not Mean
   "Skip" (both under Common Mistakes) apply.

### Step 0 — Load the canonical workflow

Fetch the real step content, then follow it as an execution protocol (not a summary):
- Use `list_documents` to find the migration workflow set (the router/entry
  workflow + its per-phase sub-workflows).
- Read the router/entry workflow first — it auto-detects the source app type and dispatches to the
  matching orchestrator; then read each phase sub-workflow as you ENTER that phase. Follow whatever
  phases and steps those documents define — this skill assumes no fixed step content of its own.

### Step 0.5 — Tracking files are the workflow's job, not this skill's

This skill creates nothing as a precondition to starting, and does not pre-create, template,
guess the schema of, or reshape any tracking artifact. Every tracking artifact belongs to a
concrete creator inside the `port_tv_app_to_vega` workflow, never this skill — find and follow
whatever workflow step sets one up, when you reach it; the file formats belong to whatever
workflow step/script writes them, not to this skill.

Your job here is discipline, not authorship:
- **Don't fabricate a tracking artifact to unblock yourself.** If one the workflow is responsible
  for does not exist yet, you haven't reached the workflow step that creates it — go find and
  follow that step instead of hand-authoring it yourself.
- **On resume**, follow **Resume steps** ("Continue" Does Not Mean "Skip"). Do not re-derive, recreate,
  or reset the tracking artifacts that the workflow created.
- **Update `.migration-checkpoint.json` after every step** once it exists, and mark a step done
  only after its output is produced and verified — never in advance. The router's Resume Checkpoint
  section (Step 2) defines the file's fields and its per-item evidence entry.

### Phases — run them in order, gated by completeness (no unnecessary stops)

Work through the workflow's phases **continuously, one after another**. Within a phase, work
step-by-step, honoring the workflow's in-phase BLOCKING GATES. At each **phase boundary** do NOT stop
to ask permission: verify the completeness check below, briefly report what the phase produced (with
evidence), then proceed to the next phase on your own. The transition gate is *completeness* — you may
only advance when the current phase's completeness check passes; if it fails, finish the missing work
first. The four major phases (typically): **VALIDATE → PLAN → EXECUTE → BUILD & VERIFY** (follow the
workflow's actual phase list, including any review/perf phases it defines after build).

#### PHASE TRANSITION PROTOCOL (mandatory — no exceptions)

Before advancing from one phase to the next, you MUST:
1. Run the health check in ADBT MCP Availability. If it fails, STOP there with its bounded exit.
2. Run the phase's completeness check (defined per-phase below).
3. Output a `[PHASE_GATE]` block containing:
   - Steps completed (list with checkmarks)
   - Steps incomplete (list, or "none")
   - Finalize gates passed (each gate with pass/fail)
   - Unit counts: total, mapped, partial, manual_review, pending
   - Verifier verdict (PLAN and EXECUTE): the first line of the phase's last `verify_workflow` result
   - VERDICT: PHASE COMPLETE → proceeding to next, OR PHASE INCOMPLETE → fixing what
4. If ANY step is incomplete, ANY gate fails, or pending > 0 → **STOP. Do NOT proceed.** Fix the
   incomplete work first. The phase transition block with a failing verdict is the evidence you caught
   yourself — it is NOT a failure, it is the protocol working.

A phase transition without this block is a DEFECT — you skipped the self-check.

#### VALIDATE — complete when

It is confirmed a valid, in-scope app for this flow, and the app name + package identity are resolved
to the app's REAL package (never a placeholder — a wrong package silently breaks Vega launch). Report,
then continue to PLAN.

#### PLAN — complete when

The migration guide contains every mandatory section AND the workflow's coverage/scorecard step (where
defined) reports its coverage with no un-analyzed / un-mapped units left unaccounted. This is the
**words-before-code** boundary: no app code until the guide is complete. Report the scorecard summary +
guide path, then continue to EXECUTE. PLAN is also complete only when the workflow's `verify_workflow`
plan check result is `PASS` or tells you to continue the workflow.

#### EXECUTE — complete when

The workflow's `verify_workflow` EXECUTE check result is `PASS` or tells you to continue the workflow, AND
the post-generation screen gate below passes for every generated screen.
Report all results, then continue to BUILD & VERIFY.

##### POST-GENERATION SCREEN GATE (after each screen file is written in EXECUTE)

Immediately after writing each screen file, verify it is NOT a stub:

1. **Real data source**: Does it import from a data directory, API module, or shared logic module?
   → MUST be YES for any screen that renders content. Exception: screens with only static text
   (dialogs, wizards with hardcoded prompts) may have no data import.
2. **Shared UI composition**: Does it use at least one component from the shared UI layer built in
   the EXECUTE pre-screen steps? → MUST be YES for content screens.
3. **No stub signatures**: Does the file contain ANY of: a "Go Back" button as the only interactive
   element; "Coming soon" / "placeholder" / "TODO" / "not implemented" as visible rendered text;
   the screen name rendered as the only content; an empty container as the entire return?
   → ANY match = **STUB DEFECT**.

If ANY check fails → DELETE the file and regenerate it properly from the guide's screen section,
the copied data file it consumes, and the shared components. Do NOT proceed to the next screen
until this gate passes.

#### BUILD & VERIFY — complete when

The workflow's build-and-verify phase (and any review/performance phases it defines) has run and its
result is reported. Do not declare the migration done before this phase; skipping it is exactly the
kind of dropped-phase failure this skill exists to prevent. Report the build/verify outcome as the
final status.

## Dependencies

Tools used from `amazon-devices-buildertools-mcp`:
- `amazon-devices-buildertools-mcp:read_document`
- `amazon-devices-buildertools-mcp:list_documents`
- `amazon-devices-buildertools-mcp:verify_workflow`
