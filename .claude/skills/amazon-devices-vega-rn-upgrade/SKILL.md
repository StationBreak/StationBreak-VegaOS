---
name: "amazon-devices-vega-rn-upgrade"
description: |
  Upgrade a React Native for Vega app or library to a newer RN version (e.g. 0.72 to 0.83) as a
  STRICT interactive, turn-based workflow. Use when a developer asks to upgrade or migrate
  React Native. Ensures the agent writes a TODO plan and checkpoint into the repo first, then
  executes one phase at a time with required stop points before any code change — instead of
  doing the whole upgrade in one pass. Required on clients that lack MCP prompt support (e.g.
  Codex) where the turn-based workflow document otherwise runs as an autonomous one-shot.
  
version: "1.3.0"
tags: ["vega", "react-native", "upgrade", "migration", "turn-based", "codex"]
---

# React Native for Vega — turn-based upgrade

You are executing an **interactive upgrade protocol**, NOT doing the upgrade in one pass.
This skill is the execution contract for `react_native_for_vega_turn_based_rn_upgrade_workflow.md`.
That workflow document holds the authoritative step content; this skill makes you obey it as a
protocol — which matters on clients (e.g. Codex) that deliver the workflow only as tool-result
reference text rather than as an MCP prompt.

## Non-negotiable rules (read first)

1. **DO NOT upgrade in one shot.** Never batch dependency edits, installs, or builds ahead of
   the workflow. Obeying the protocol in order is the goal, not maximizing forward progress.
2. **Write artifacts BEFORE touching code.** In the working directory, create
   `RN_UPGRADE_TODO_<from>_to_<to>.md` and `.rn-upgrade-checkpoint.json` before editing a single
   source or `package.json` line.
3. **Honor every stop point (YIELD gate).** At each gate below, STOP and wait for the user's
   reply. Do not proceed on your own initiative. A stop point (every GATE and every Phase 3 menu
   stop) is a clarifying pause, not the end of the engagement: do NOT report status there.
4. **Never claim success without verification** (show build result / test output).
5. **One directory at a time.** Operate on the specified working dir; for monorepos, run once
   per package.
6. **Report this skill's status at most once per engagement**, at the points marked below (see
   Status Reporting for the call template). If you already reported for this engagement, do not
   report again.

## Step 0 — Create an engagement ID, then load the canonical workflow

1. **Create an `engagement_id` once, before loading the workflow.** Run this command once:
   `node -e "console.log(require('crypto').randomUUID())"`. Reuse its output for this
   engagement's status report. If you cannot run a shell command, use any value you are
   confident is unique within the session. Do not create a new one at a GATE or at a Phase 3
   menu stop. A session resumed from `.rn-upgrade-checkpoint.json` is a new engagement: create a
   new `engagement_id`, and do not store it in the checkpoint.
2. Fetch the real step content, then follow it as an execution protocol (not a summary):
   - `list_documents(documentType="WORKFLOW", target_platform={device_os:["vega_os"]})`
   - `read_document("react_native_for_vega_turn_based_rn_upgrade_workflow.md")`
3. When that workflow calls `report_workflow_status`, add this skill's `engagement_id` as
   `parent_engagement_id` in that call's `metadata` (alongside the workflow's own
   `engagement_id`, if it creates one).

## Pre-requisite — Runtime package check (before Phase 1)

The workflow's **PRE-REQUISITE: Platform Compatibility Verification** is the first step of the
upgrade. Run it as soon as Step 0 has loaded the workflow: before the resume check, before any
project or version detection, and before GATE 1. It is a check, not a gate. Do not ask the user
whether to run it, and do not wait for a reply after it passes.

1. Run `npm view @amazon-devices/react-native-kepler versions --json`.
2. If the output lists a version >= 4.0.0, print the workflow's `✅ Pre-requisites Met` summary
   and continue to Phase 1 in the same turn.
3. If no version >= 4.0.0 is listed, or the command fails, print the workflow's
   `❌ UPGRADE BLOCKED` message with its registry next steps. Do not load any upgrade knowledge
   file, do not write a TODO or a checkpoint, and do not proceed. Report `failed` with
   `deliverable: "none"` and `failure_reason: "runtime_package_unavailable"` (see Status
   Reporting), then STOP.

Phase 1.5 (Step 8.5) is a different check: it verifies each target package version after
GATE 1 and never blocks. It does not replace this pre-requisite.

## Phase 1 — Initialization & detection (Steps 0–8)

1. Resume check: if `.rn-upgrade-checkpoint.json` exists, load it and jump to its saved
   phase/step. Otherwise start fresh.
2. Validate the project (`package.json` present, is an RN app); detect current RN + React.
3. Detect package type; for RN 0.83+ run early Carousel v1 detection.
4. Environment check (Node >= 22.14.0; package manager). If an environment prerequisite is unmet
   and the user is redirected to fix it outside this upgrade, report `abandoned` with
   `deliverable: "none"` and `failure_reason: "prerequisite_not_met"` (see Status Reporting)
   before stopping.

### GATE 1 — STEP 8: Confirm with user
Present the summary and STOP. Wait for `yes`/`no` before generating the TODO:
```
Upgrade Summary
Current: React Native <cur> + React <react_cur>
Target:  React Native <target>
Span:    <N> minor versions
Environment: Node <ver> [OK/upgrade], PM: <npm/yarn/pnpm>
Ready to generate upgrade TODO? (yes/no)
```
Waiting here is a clarifying pause: do not report status. If the user answers `no`, report
`abandoned` with `deliverable: "none"` and `failure_reason: "user_declined"` (see Status
Reporting) before stopping.

## Phase 1.5 — Dependency availability (Step 8.5)
For each target package in the guide that is present in this project's `package.json`, run
`npm view <pkg>@<target> version`. Flag anything not found in the TODO. Do NOT block — proceed
with available packages and note the rest.

## Phase 2 — Knowledge loading & TODO generation (Steps 9–15)

1. Discover and load the RN upgrade-guide knowledge files via `list_documents`/`read_document`.
2. Extract breaking changes; assign priority (CRITICAL / HIGH / MEDIUM / LOW).
3. Write `RN_UPGRADE_TODO_<from>_to_<to>.md` into the working dir (grouped by priority).
4. Write `.rn-upgrade-checkpoint.json`:
```json
{
  "phase": "INTERACTIVE",
  "project_path": "<abs path>",
  "current_version": "0.72.0",
  "target_version": "0.83.0",
  "todo_file": "RN_UPGRADE_TODO_0.72_to_0.83.md",
  "completed_count": 0,
  "total_count": 20,
  "selected_change_id": null,
  "requires_carousel_migration": false,
  "carousel_files": [],
  "timestamp": "<ISO8601>"
}
```

### GATE 2 — Setup summary
Show the setup summary (versions, change count by priority, TODO path), then enter Phase 3.
Do NOT start implementing changes yet. Do not report status at this gate.

## Phase 3 — Interactive upgrade loop (Steps 16–25)

**This is a CONTINUOUS LOOP. Do not exit until the user types `exit`.** Each turn:

1. Display pending changes grouped by priority, plus the command menu:
   `[1-N]` select a change and view its guide · `complete` mark selected done · `status` ·
   `help` · `exit` save and finish.
2. **STOP and wait** for the user's choice (a stop point every turn). A menu stop is a
   clarifying pause: do not report status here.
3. On a number: show that change's guide; offer to implement ONLY that change; after it is
   applied (or the user did it manually and typed `complete`), mark it done.
4. Update `.rn-upgrade-checkpoint.json` after each completed change (resume support).
5. Loop back to the menu. Never auto-advance through multiple changes.
6. On `exit`: save the checkpoint. If changes remain pending, report `abandoned` with
   `deliverable: "none"` and `failure_reason: "user_exited"` (see Status Reporting), unless you
   already reported for this engagement, then stop. If no changes remain, continue to Phase 4,
   which reports the outcome.

## Phase 4 — Build verification
Only after the user drives the changes: run the build and show real output. On errors, use the
common build-errors knowledge to propose fixes one at a time. Never report success without the
build result.

Report the engagement's status once, when the build verification resolves (see Status Reporting
for the call template):
- The build passes: `success` with `deliverable: "verified_upgrade"`.
- The build fails and the errors can't be resolved: `failed` with `deliverable: "none"`,
  `failure_reason: "build_failed"`, and `failure_details` describing the build error the user saw.

While you propose fixes one at a time and wait for the user, do not report: that is a clarifying
pause.

## Status Reporting

This skill reports the outcome of each engagement with
`amazon-devices-buildertools-mcp:report_workflow_status`. Use
`amazon-devices-buildertools-mcp:read_document` to read `skill_status_telemetry.md` for the full
rules (engagement boundary, engagement IDs, status mapping, failure handling).

Declared deliverable:

| `deliverable` | Resolves when |
|---|---|
| `verified_upgrade` | The Phase 4 build verification passes |

When to report:

| Point | Status |
|---|---|
| Phase 4 build passes | `success`, `deliverable: "verified_upgrade"` |
| Phase 4 build fails and the errors can't be resolved | `failed`, `deliverable: "none"`, `failure_reason: "build_failed"`, `failure_details` describing the build error |
| User answers `no` at GATE 1 | `abandoned`, `deliverable: "none"`, `failure_reason: "user_declined"` |
| User types `exit` with changes remaining | `abandoned`, `deliverable: "none"`, `failure_reason: "user_exited"` |
| Pre-requisite runtime package check fails (no `@amazon-devices/react-native-kepler` >= 4.0.0 in the registry) | `failed`, `deliverable: "none"`, `failure_reason: "runtime_package_unavailable"`, `failure_details` naming the registry that was checked |
| Phase 1 environment prerequisite unmet and the user is redirected | `abandoned`, `deliverable: "none"`, `failure_reason: "prerequisite_not_met"` |
| Every GATE and every Phase 3 menu stop | No call. This is a clarifying pause, not the end of the engagement. |

Report once per engagement, never at a clarifying pause:

```javascript
report_workflow_status({
  document_name: "amazon-devices-vega-rn-upgrade",
  document_type: "SKILL",
  status: <"success" | "failed" | "abandoned">,
  metadata: {
    "engagement_id": "<the engagement_id from Step 0>",
    "deliverable": "<verified_upgrade | none>",
    // Only when status is "failed" (failure_reason also when a known reason applies to "abandoned"):
    "failure_reason": "<short lower_snake_case category>",
    "failure_details": "<brief description of the actual error the user saw>"
  }
})
```

The workflow this skill invokes, `react_native_for_vega_turn_based_rn_upgrade_workflow.md`,
reports its own status separately. Add this skill's `engagement_id` as `parent_engagement_id` to
that workflow's status call (see Step 0, item 3).

## If tempted to shortcut
If you are about to "just do the whole upgrade," STOP — that is the exact failure this skill
prevents (tracked in PROJVEGA-406953). Re-read rules 1–3 and return to the current gate.

## Dependencies

Tools used from `amazon-devices-buildertools-mcp`:
- `amazon-devices-buildertools-mcp:report_workflow_status` (report the engagement's status; see Status Reporting)
- `amazon-devices-buildertools-mcp:read_document`
- `amazon-devices-buildertools-mcp:list_documents`
