---
name: "amazon-devices-vega-media-diagnosis"
description: |
  Diagnose manifest-related playback problems in a Vega app: a manifest that fails to load or parse (Shaka Player / dash.js / hls.js manifest errors), live or DVR playback that stalls, freezes or lags more the longer it plays, and media-related ANRs (the app killed as not responding while a live or DVR stream plays).
  Use when debugging those, even when phrased as a plain symptom (e.g., "live TV stutters after a while", "the stream won't load", "Shaka error 4001", "the app is killed during playback").
  
version: "1.0.0"
tags: ["vega", "media", "playback", "diagnostics", "manifest", "anr", "shaka-player", "dashjs", "hlsjs"]
---

# Media Diagnosis

## Prerequisites

This skill requires the `amazon-devices-buildertools-mcp` MCP server. Install
the MCP server in your AI agent's MCP configuration. Example:

    {
      "amazon-devices-buildertools-mcp": {
        "command": "npx",
        "args": ["-y", "@amazon-devices/amazon-devices-buildertools-mcp@latest"]
      }
    }

## Overview

This skill owns the media **triage table** for manifest load and parse errors,
large-manifest JS-thread ANRs and stalls that grow with live or DVR playback.
The `diagnose_media_playback` prompt owns the **flow**: it collects the inputs
and, in its triage step, sends you to the table below. You, the agent, pick the
one matching row there and run that row's workflow. The order is always this
skill, then the prompt, then one workflow; nothing routes back. Each of those workflows
ends in exactly one outcome: developer fix applied, platform limitation named
with its alternative, a fully-packaged escalation, or, for the large-manifest
workflow only, the hand-back "not a manifest problem" to the fix it names. Other media problems are
out of scope for this skill.

## Core Concepts

- Every media workflow **measures before it recommends**: the developer's own
  manifest, player configuration and device timing.
- Fixes are ranked by evidence with one shared rule,
  `react_native_for_vega_media_fix_ranking.md`, not applied in a fixed order.
- An **ANR is classified first** by `diagnose_crash.md` and
  `vega_analyze_anr_crash.md`; only a media-related ANR (JS thread, MSE player
  active) comes back to this table.

## Common Mistakes

| Problem | Fix |
|---|---|
| Treating every playback ANR as a manifest problem | Run `diagnose_crash.md` first; its media check decides whether the ANR is media-related |
| Forcing a manifest diagnosis when no row fits | No row matches: this skill does not apply |
| Recommending fixes before measuring | Run the workflow's measurement steps first |

## Workflow

1. **ANR** (the app was killed as not responding): use
   `amazon-devices-buildertools-mcp:read_document` to read `diagnose_crash.md`
   and follow it first. Then:
   - **It hands the ANR back as media-related:** use the **Media ANR** row
     below and go to step 3, carrying the symptom, the ACR summary (or that
     there is none) and any manifest or player files already shared; the
     workflow asks for anything missing, including the manifest.
   - **It does not:** finish with that workflow's outcome; this skill does not
     apply.
2. **Any other symptom:** use `amazon-devices-buildertools-mcp:read_document`
   to read `diagnose_media_playback.md` and follow it. In the prompt's triage
   step, you, the agent following the prompt, pick the row: match the symptom
   to exactly one row of the table below. If no row matches, this skill does
   not apply.
3. Use `amazon-devices-buildertools-mcp:read_document` to read the workflow
   named in the matched row, follow it, and end with its single outcome
   (developer fix applied, platform limitation named with its alternative, or
   the fully-packaged escalation in `vega_media_escalation.md`). If a document name cannot be
   found, use `amazon-devices-buildertools-mcp:search_documentation` to locate
   it.

## Debugging playback

| Symptom | Workflow |
|---|---|
| **Media ANR**: a JS-thread ANR while an MSE player was active, handed over by `vega_analyze_anr_crash.md` or `diagnose_crash.md` | `vega_resolve_large_manifest_js_thread_anr.md` |
| **Manifest parsing / load errors** (no ANR; there is a player error or a failed load): the manifest fails to load or parse, Shaka Player `MANIFEST.*` error codes, unsupported content, missing or duplicated tracks, or a native-parsing log line together with a load or parse error. A native-parsing log line with no error is not this row: it belongs to the row that matches the playback symptom (**Playback that gets worse as it runs**, or **Slow startup or slow manifest parsing on the JS thread**) | `vega_debug_manifest_parsing.md` |
| **Playback that gets worse as it runs** (no ANR): stalls, freezes or UI lag that line up with manifest refreshes, or that grow with live or DVR playback time. The workflow measures first; when it finds no manifest or track-count growth, its growth gate ends in the escalation package instead of a manifest diagnosis | `vega_resolve_large_manifest_js_thread_anr.md` |
| **Slow startup or slow manifest parsing on the JS thread** (no ANR, no player error, no failed load, and playback does not get worse over time): the first manifest parse or each refresh is slow and steady, with or without a native-parsing log line. The workflow measures the parse and refresh cost on the device first, then checks whether the player version has a native parsing path; it keeps this symptom only when the manifest parser or XML/DOM functions lead the turn, or when DRM setup leads startup and the manifest repeats its DRM block per Representation or its key per segment | `vega_resolve_large_manifest_js_thread_anr.md` |

<!-- Add one row per media debugging workflow. Keep rows symptom-first and mutually exclusive. -->

**No row matches.** This skill does not apply; do not force a manifest diagnosis.
For other playback problems, use `react_native_for_vega_debugging_tool_router.md`.

## Dependencies

Tools used from `amazon-devices-buildertools-mcp`:
- `amazon-devices-buildertools-mcp:read_document`
- `amazon-devices-buildertools-mcp:search_documentation`

> For the Vega media player, see the [Shaka Player
> integration](https://developer.amazon.com/docs/vega/latest/media-player-shaka-player.html)
> page; for ANRs and crashes, see the [triage
> guidelines](https://developer.amazon.com/docs/vega/latest/triage-guidelines.html).
