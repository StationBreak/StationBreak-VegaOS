---
name: "amazon-devices-vega-media-player"
description: |
  W3C MSE/EME standard media playback on Vega — the VideoPlayer component, URL and MSE playback
  modes, DRM, adaptive streaming, and the environment and capability gate that runs before any of it.
  Use when implementing media or video playback in a Vega application.
  Use when adding DRM-protected playback, selecting a key system such as Widevine or PlayReady, or
  declaring the manifest services content decryption needs.
  Use when integrating a JavaScript MSE player such as ShakaPlayer, hls.js or dash.js, or playing
  HLS or DASH adaptive content.
  Use when deciding whether a media feature can run on the Vega Virtual Device or requires a
  physical Fire TV device.
  For debugging playback, use the amazon-devices-vega-media-diagnosis skill.
  
version: "1.2.0"
tags: ["vega", "media-player", "video", "drm", "playback", "w3c-media"]
---

# Media Player

## Prerequisites

This skill requires the `amazon-devices-buildertools-mcp` MCP server. Install the MCP server in your AI agent's MCP configuration. Example:

    {
      "amazon-devices-buildertools-mcp": {
        "command": "npx",
        "args": ["-y", "@amazon-devices/amazon-devices-buildertools-mcp@latest"]
      }
    }

## Overview

Vega uses the W3C MSE/EME standard for media playback — not ExoPlayer or platform-specific players. The `VideoPlayer` component from `@amazon-devices/react-native-w3cmedia` implements the W3C HTMLMediaElement interface with two playback modes:

- **URL mode** — for MP4/MP3 flat files, basic playback
- **MSE mode** — for adaptive streaming (HLS/DASH), DRM content, Shaka Player integration

**Debugging playback.** To debug manifest load or parse errors, live or DVR
playback that stalls or freezes more the longer it plays, or media-related
ANRs, use the `amazon-devices-vega-media-diagnosis` skill, whose entry is
`diagnose_media_playback.md`. A debugging request goes straight to that skill:
the environment preflight and the TARGET and verdict lines in the Workflow
below are for implementing playback and do not apply to it.

## Core Concepts

- Media playback uses `VideoPlayer` and `KeplerVideoView` from `@amazon-devices/react-native-w3cmedia`
- DRM requires both `com.amazon.drm.key` and `com.amazon.drm.crypto` services in manifest.toml
- Manifest.toml must declare media services under `[wants]` — missing services cause silent playback failures
- Always handle `MEDIA_ERR_*` error codes from the HTMLMediaElement interface
- Babel config must enable automatic JSX runtime with `@babel/plugin-transform-react-jsx`

### Environment gating

Media capability on Vega depends on the target, and on the Vega Virtual Device it depends on the
host machine. Two rules carry most of the risk, so they are stated here rather than only linked.

- **DRM-protected playback needs a physical Fire TV device unless the content is L3 and the host is
  a Mac M-series machine.** This is the rule, not the verdict. The verdict comes from the
  target-and-level table in Check 3 of the environment preflight, the check that states a verdict
  for each required capability. Read it off that table rather than deriving one here, and do not
  restate the table in your reply.
  - The level is only ever needed when a Mac M-series host running the Vega Virtual Device is the
    target. On every other target the verdict is the same at every level, so do not ask for it.
  - When that *is* the target, ask the developer for the level. Assume above L3 only if they cannot
    say, and then say the verdict would improve if the content is confirmed L3.
  - Symptom when DRM is unavailable: content-decryption-module creation fails at playback start
    (with ShakaPlayer, `Shaka Error DRM.FAILED_TO_CREATE_CDM`). This is an environment limit, not
    an application defect — do not debug app code, manifest declarations or player configuration
    for it first.
- **There is one secure video decoder.** For back-to-back protected playback, deinitialize the
  first `VideoPlayer` and await completion before initializing the second.

## Common Mistakes

| Problem | Fix |
|---|---|
| No video output, no errors | Missing media services in manifest.toml `[wants]` section |
| DRM content fails to play | Two unrelated causes, and the target is the one to rule out first: the target may not support DRM at all, which [react_native_for_vega_media_environment_preflight.md](react_native_for_vega_media_environment_preflight.md) reports with its symptom and the alternative; otherwise add both `com.amazon.drm.key` and `com.amazon.drm.crypto` services |
| Using ExoPlayer or react-native-video | Vega uses W3C standard — use `@amazon-devices/react-native-w3cmedia` |
| Video keeps playing after navigating away | Pause and reset in useEffect cleanup: `video.current.pause()` |
| Live/DVR playback lags, freezes or the app is killed as not responding | Use the `amazon-devices-vega-media-diagnosis` skill (see **Debugging playback** in the Overview) |
| Slow startup or slow HLS/DASH manifest parsing on the JS thread (no ANR, no error, not getting worse over time) | Use the `amazon-devices-vega-media-diagnosis` skill, triage row **Slow startup or slow manifest parsing** |

Use `amazon-devices-buildertools-mcp:search_documentation` to find troubleshooting guides and learn more about any topic.

## Workflow

1. **Resolve the environment first, and treat it as a precondition.** Use
   `amazon-devices-buildertools-mcp:read_document` to read
   `react_native_for_vega_media_environment_preflight.md` and follow it. It resolves the target and
   gives a verdict for every capability the request needs. Do not output implementation guidance,
   code or manifest entries before this. If the document cannot be read, say so and stop — do not
   substitute your own knowledge for it.

   Then open your reply with the target line followed by one verdict line per capability, before
   anything else:

       TARGET: <target>
       VERDICT: <capability> — <verdict>

   Fill the three placeholders as follows, and do not nest anything inside them:

   - `<target>` is the target exactly as the preflight stated it in its Check 1 result line, so the
     two never disagree. If the preflight has not run or could not resolve one, use
     `not yet determined`.
   - `<capability>` is the capability being judged, named as the preflight named it.
   - `<verdict>` is exactly one of `supported here`, `supported only on physical hardware`, or
     `not supported`.

   Repeat the `VERDICT` line once per capability the request needs. Use those three verdicts exactly
   as written — they are the three the preflight defines. Do not invent a fourth such as "limited"
   or "host-dependent"; if a capability depends on the host or on the content, the preflight already
   resolves it to one of the three.
2. Use `amazon-devices-buildertools-mcp:read_document` to read `react_native_for_vega_media_player.md` for the complete implementation guide
3. Use `amazon-devices-buildertools-mcp:list_documents` to discover related media docs (DRM setup, EME architecture, media best practices)
4. Use `amazon-devices-buildertools-mcp:search_documentation` to find specific media topics

## Dependencies

Tools used from `amazon-devices-buildertools-mcp`:
- `amazon-devices-buildertools-mcp:read_document`
- `amazon-devices-buildertools-mcp:list_documents`
- `amazon-devices-buildertools-mcp:search_documentation`
