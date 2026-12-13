---
name: "amazon-devices-vega-app-performance"
description: |
  Performance optimization, KPI targets, and diagnostics for Vega applications — including which component is re-rendering, unnecessary or wasted re-renders, UI jank / stutter, dropped frames, slow app launch, key-input latency, and CPU hot functions. Also covers debugging Vega WebView apps (apps whose primary screen is web content in a WebView): a screen that won't render, a blank or white screen, a page that won't load, a wrong or broken DOM/CSS layout, a web page that throws a JavaScript error, or a WebView that is blank or slow.
  Use when improving app performance or diagnosing any performance, rendering, or re-render issue, even when phrased as a plain symptom or a code question (e.g., "which component is re-rendering?", "why isn't my screen rendering?", "my web page won't render", "the DOM is wrong", "my web app throws a JS error", "the WebView is blank or slow", "blank white screen", "my page won't load").
  
version: "1.5.0"
tags: ["vega", "performance", "optimization", "kpi", "diagnostics"]
---

# App Performance

## Prerequisites

This skill requires the `amazon-devices-buildertools-mcp` MCP server. Install the MCP server in your AI agent's MCP configuration. Example:

    {
      "amazon-devices-buildertools-mcp": {
        "command": "npx",
        "args": ["-y", "@amazon-devices/amazon-devices-buildertools-mcp@latest"]
      }
    }

## Overview

Vega apps have specific performance KPI targets enforced by the platform. Performance optimization should be integrated early — not as an afterthought.

## Core Concepts

Performance on Vega apps is measured against several KPIs. See [Measure App KPIs](https://developer.amazon.com/docs/vega/latest/measure-app-kpis.html) for the full reference. Key KPIs and guidelines:

| KPI | Test Scenario | Guideline |
|---|---|---|
| Time-to-First-Frame | Cool start | < 1.5s |
| Time-to-First-Frame | Warm start | < 0.5s |
| Time-to-Fully-Drawn | Cool start | < 8.0s |
| Time-to-Fully-Drawn | Warm start | < 1.5s |
| Foreground Memory | App in foreground | < 400 MiB |
| Background Memory | App in background | < 150 MiB |
| Video Fluidity | Video playback | > 99% |
| Time-to-First-Video-Frame | Video playback | < 2500 ms |
| UI Fluidity | UI interaction | > 99% |
| App Event Response Time - Focus | UI interaction | < 200 ms |
| Key pressed/released latency | Video playback | < 100 ms |

- Never bundle React/React Native — these are system-provided
- Use `React.memo()` and native animation drivers to minimize re-renders
- Use KPI Visualizer tool to measure KPIs before optimizing

## Common Mistakes

| Problem | Fix |
|---|---|
| Slow cold start | Defer non-critical initialization, use lazy loading for screens |
| High memory usage | Implement image downsampling, clear unused resources, use proper cache eviction |
| Janky UI scrolling | Use native drivers for animations, implement view recycling, minimize JS bridge traffic |
| Bundle too large | Never include React/React Native, use dynamic imports for large features |
| No performance data | Use `vega exec perf kpi-visualizer` to measure KPIs before optimizing |

Use `amazon-devices-buildertools-mcp:search_documentation` to find troubleshooting guides and learn more about any topic.

## Workflow

0. **Create an `engagement_id` once, at the start of the engagement.** Run `node -e "console.log(require('crypto').randomUUID())"` once and reuse the value for this engagement's status report (if you cannot run a shell command, use any value you are confident is unique within the session). Do not create a new one when you pause to ask the developer a question. This is the only action before step 1's router check.
1. **Route via the debugging tool router FIRST — before any diagnosis.** For any performance, rendering, re-render, UI-fluidity, or "jank" request — including plain symptoms like "why isn't my screen rendering?", a blank/white screen, or a page that won't load — work through these sub-steps in order, before running any other tool, analyzing a trace, or reading code:
   - **(a) Consult the router and let it run its native pre-check and app-type gate FIRST.** Use `amazon-devices-buildertools-mcp:read_document` to read `react_native_for_vega_debugging_tool_router.md`. Follow its **Step 0 native-app pre-check before anything else**: if the app is a native (C++) Vega app, STOP — do NOT run the detector; before stopping, report `abandoned` with `deliverable: "none"` and `failure_reason: "native_app_out_of_scope"` (see Status Reporting), then route to native debugging as the router directs. React Native DevTools, the DevTools Profiler, why-did-you-render, and the RN version gate do NOT apply to a native app, even when the request names one of them. `get_app_hot_functions` and the Activity Monitor CPU-profile / hot-function path also do NOT apply to a native app: they read only a React Native Hermes CPU profile (`*-converted.json`), and there is no native per-function CPU tool. Only for a JavaScript (React Native or WebView) app do you then **run the Vega app-type detection contract yourself in this session** — `read_asset` the detector script and `execute_bash` it, then branch on its exit code (per `vega_app_type_detection.md`). Do NOT decide WebView vs VegaScript by reading `package.json`/`manifest.toml`/`src/`, and do NOT hand the detector back to the developer to run — you run it and read its exit code before naming any tool. A **WebView app** (detector exit 3) follows the router's WebView decision matrix (web content debugs with Chrome DevTools; native-layer launch/input and KPI scoring use the same tools as any Vega app); a **VegaScript app** (exit 0) — a genuine React Native app, since Step 0 already excluded native (C++) apps — uses the RN version gate; an **ambiguous** result (exit 4) means STOP and ask the developer which surface to debug — this is a clarifying pause, so do NOT report status here. The router is the single source of truth for tool selection.
   - **(b) For a VegaScript app, apply the version gate.** Detect the RN version from the app's `package.json` (`react-native`, `@amazon-devices/react-native-kepler`; React 19 indicates the RN 0.83 / Static Hermes stack) and follow the router's RN matrix.
   - **(c) Disambiguate a vague symptom.** If the request could map to more than
     one router row — a bare "slow", "laggy", "sluggish", or "not performing
     well" (app-launch TTFF/TTFD vs. navigation jank / re-render vs. key-input
     latency vs. CPU hot functions; and for a WebView app, web-content janky vs.
     native launch vs. KPI score) — ask the developer which symptom they mean
     before selecting a tool. This is a clarifying pause, so do NOT report
     status here. Route directly only when the symptom clearly maps to one row
     (e.g., "which component is re-rendering", "slow to launch"). If the symptom
     is a manifest problem during video playback (live or DVR playback that
     stalls, freezes or lags more the longer it plays, or a manifest that fails
     to load or parse while HLS/DASH plays; an ANR goes to `diagnose_crash`
     instead), route
     directly to the `amazon-devices-vega-media-diagnosis` skill (entry
     `diagnose_media_playback.md`) (if that skill is not installed,
     `read_document` `vega_debug_manifest_parsing.md` for load or parse errors,
     or `vega_resolve_large_manifest_js_thread_anr.md` for stalls and freezes)
     and follow
     the workflow it selects, passing this skill's `engagement_id` as
     `parent_engagement_id` in its `report_workflow_status` call; this
     engagement reports at step 5 when you hand back the diagnosis.
   - **(d) Invoke the selected tool — do not just name it.** This step applies only to a JavaScript (React Native or WebView) app; sub-step (a)'s Step 0 pre-check has already stopped any native app and routed it to native debugging, so never bring up RN DevTools or the DevTools Profiler for a native app. On RN 0.83+ (Static Hermes), re-render / UI-fluidity debugging routes to the DevTools Profiler: `read_document` `react_native_for_vega_open_devtools_workflow.md` and execute that workflow to bring DevTools up on the device (it self-checks eligibility, needs a connected device + Metro, and hands off to the user). While that workflow waits at one of its YIELDs (for example, asking the developer to start Metro), do NOT report status: this is a clarifying pause. If it STOPs at a failure exit, report `failed` with `deliverable: "none"`, the same `failure_reason` the workflow reported (`bring_up_failed` or `devtools_open_failed`) and `failure_details`. If it STOPs at its eligibility gate (the app is not eligible for DevTools), do NOT report yet: continue with the legacy tool the router's RN matrix selects for the app's version, and report when that engagement ends. When that workflow calls `report_workflow_status`, add this skill's `engagement_id` as `parent_engagement_id` in that call's `metadata` (alongside the workflow's own `engagement_id`, if it creates one). For a WebView app, invoke the tool the router's WebView decision matrix selects for the sub-symptom. Do not stop at telling the user to "use RN DevTools" in prose. When DevTools is open and connected on the device and handed off to the developer, report `success` with `deliverable: "tool_end_state"` (see Status Reporting). Only the DevTools hand-off reports `tool_end_state`: a tool that returns a result for you to interpret (for example `analyze_perfetto_traces`, `get_app_hot_functions`, KPI Visualizer output, or Chrome DevTools findings you read) does not report here, and the engagement continues and reports at step 5 when you hand back the diagnosis (`diagnosis_delivered`) or verify a fix (`fix_verified`).
   - **(e) Keep the right tool for the job.** Do not default to Perfetto trace analysis or manual code review for the re-render cause on 0.83+. App-launch (TTFF/TTFD) and key-input latency stay on `analyze_perfetto_traces` regardless of version.
2. Use `amazon-devices-buildertools-mcp:read_document` to read `react-native-for-vega-performance-best-practices.md` for optimization patterns
3. To measure KPIs, use `amazon-devices-buildertools-mcp:read_document` to read `vega_cli_commands_exec_perf.md` for the KPI Visualizer tool
4. Based on the results, use `amazon-devices-buildertools-mcp:list_documents` or `amazon-devices-buildertools-mcp:search_documentation` to find relevant diagnosis docs for the specific issue (slow launch, re-renders, memory leaks, fluidity)
5. **Report the engagement's status once, when a deliverable resolves** (see Status Reporting for the call template). Only the step 1(a) native-app STOP and the step 1(d) DevTools hand-off or DevTools failure STOP report earlier; every other engagement reports here:
   - You hand back a diagnosis of the issue: `success` with `deliverable: "diagnosis_delivered"`.
   - A fix is applied and verified against the relevant KPI: `success` with `deliverable: "fix_verified"`.
   - The detector or a routed tool errors (after its prerequisites were met) and no deliverable can be produced: `failed` with `deliverable: "none"`, `failure_reason` and `failure_details`.
   - The developer redirects to something else or declines to continue: `abandoned` with `deliverable: "none"`.

## Status Reporting

This skill reports the outcome of each engagement with `amazon-devices-buildertools-mcp:report_workflow_status`. Use `amazon-devices-buildertools-mcp:read_document` to read `skill_status_telemetry.md` for the full rules (engagement boundary, engagement IDs, status mapping, failure handling).

Declared deliverables:

| `deliverable` | Resolves when |
|---|---|
| `diagnosis_delivered` | The agent hands back a diagnosis of the issue |
| `fix_verified` | A fix is applied and verified against the relevant KPI |
| `tool_end_state` | DevTools is open and connected on the device and handed off to the developer (the DevTools path in step 1(d)). Tools that return a result for you to interpret report `diagnosis_delivered` or `fix_verified` instead. |

When to report:

| Point | Status |
|---|---|
| DevTools is open and connected on the device and handed off to the developer (step 1(d)) | `success`, `deliverable: "tool_end_state"` |
| A diagnosis is handed back or a fix is verified (step 5) | `success` with `diagnosis_delivered` or `fix_verified` |
| A tool or detector errors after its prerequisites were met, and no deliverable can be produced | `failed` with `failure_reason` and `failure_details` |
| The DevTools workflow (step 1(d)) STOPs at a failure exit | `failed`, `deliverable: "none"`, the workflow's `failure_reason` (`bring_up_failed` or `devtools_open_failed`) and `failure_details` |
| The DevTools workflow STOPs at its eligibility gate | No call. Continue with the legacy tool the router selects. |
| Step 1(a) native-app STOP | `abandoned`, `deliverable: "none"`, `failure_reason: "native_app_out_of_scope"` |
| The developer redirects or declines | `abandoned`, `deliverable: "none"` |
| Step 1(a) ambiguous detector result (exit 4), the step 1(c) clarifying question, or the DevTools workflow waiting at a YIELD (for example, asking the developer to start Metro) | No call. This is a clarifying pause, not the end of the engagement. |

Report once per engagement, never at a clarifying pause:

```javascript
report_workflow_status({
  document_name: "amazon-devices-vega-app-performance",
  document_type: "SKILL",
  status: <"success" | "failed" | "abandoned">,
  metadata: {
    "engagement_id": "<the engagement_id from Workflow step 0>",
    "deliverable": "<diagnosis_delivered | fix_verified | tool_end_state | none>",
    // Only when status is "failed" (failure_reason also when a known reason applies to "abandoned"):
    "failure_reason": "<short lower_snake_case category>",
    "failure_details": "<brief description of the actual error the user saw>"
  }
})
```

A workflow this skill invokes (for example, `react_native_for_vega_open_devtools_workflow.md` in step 1(d)) reports its own status separately. Add this skill's `engagement_id` as `parent_engagement_id` to that workflow's status call.

## Dependencies

Tools used from `amazon-devices-buildertools-mcp`:
- `amazon-devices-buildertools-mcp:read_document`
- `amazon-devices-buildertools-mcp:list_documents`
- `amazon-devices-buildertools-mcp:search_documentation`
- `amazon-devices-buildertools-mcp:read_asset` (fetch the app-type detector script for the router's app-type gate)
- `amazon-devices-buildertools-mcp:report_workflow_status` (report the engagement's status; see Status Reporting)

Also required by the app-type gate (step 1a): `execute_bash` (run the detector script and read its exit code).
