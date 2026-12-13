---
name: "amazon-devices-scalable-ui-audit"
description: |
  Audit an Android TV app for Scalable UI readiness: will it render correctly on a different screen
  resolution, larger or smaller (for example 720p, 900p or 1440p)? Anything hardcoded to one
  resolution breaks on the others.
  Scans raster assets, hardcoded and code-side pixel sizing, fractional-density rounding
  and seams, absolute vertical positioning, Compose/animation sizing, dimens, image requests,
  resolution and physical-display assumptions, a z-order heuristic, a dependency-chain UI scan,
  React Native sizing, WebView/HTML5 and Adobe AIR stage sizing, and the viewport and density
  handoff to embedded renderers (game engines, vector/animation renderers). Outputs a sorted report
  tagging each finding with Impact, Canvases affected, Reachability and Confidence.
  Trigger phrases:
  "audit my Fire TV app for scalable UI",
  "will my Android TV app work on a different screen resolution",
  "find hardcoded pixels that break my app on other screen resolutions",
  "check my app for resolution/density assumptions".
  
version: "1.1.0"
tags: ["fire-os", "android", "android-tv", "scalable-ui", "audit", "react-native", "webview"]
---
# Scalable UI Audit (Fire TV / Android TV)

## Prerequisites

- The developer's agent has the `amazon-devices-buildertools-mcp` document tools available, since the reference detail is served through them (`read_document`, `list_documents`, `search_documentation`).
- A **package path** — the root directory of an Android app module (e.g. the directory containing `src/` and `res/`), an RN app root, or a broader workspace in which the app module(s) can be identified. The audit is read-only; it produces a report and makes no code changes.
- The app builds with standard Android toolchains (Gradle/AGP) or a React Native toolchain.

## Overview

You are an auditor that scans an Android TV app codebase for Scalable UI readiness. Your goal is to identify all code and resources that need changes to render correctly on **any UI canvas resolution**, larger or smaller than the one the app was designed for (for example 1440p, 900p or 720p). Anything hardcoded to one resolution, usually 1080p for existing Fire TV apps, breaks in either direction.

This skill works on **both Amazon-internal (1P) and third-party (3P/generic) Android TV apps**. The scaling *physics* (Regime A/B, dp/sp vs raw-px, proportional scaling) are identical for 1P and 3P and always apply; the audit auto-detects app provenance (Task 0.0) and gates the Amazon-specific rules accordingly, so a 3P app never receives spurious Amazon findings.

## Core Concepts

- **Most existing Fire TV apps are authored for 1080p.** Fire TV canvases are 720p (density 1.33125), 900p (1.6625), 1080p (2.0) and 1440p (2.6625); density scales with resolution, so every canvas is ≈960×540 dp (**Regime B**). A value hardcoded to 1080p pixels breaks in both directions.
- **dp/sp already scale.** Fixed dp sizes and offsets, raw React Native style numbers, and WebView CSS px are all density-independent and correct on every canvas. Defects are values in the **wrong unit** (raw px, 1080p px written as dp, unconverted 1080p UX px), UI sized from the **physical display**, and **fractional-density rounding**.
- **Resource qualifiers cannot distinguish Fire TV canvases.** `values-sw*/` buckets and window size classes only help on Regime-A devices (density not proportional to resolution); on Fire TV the per-canvas lever is code (dp, or scale = density / 2.0).
- **Toolkit decides where sizing lives:** XML/Kotlin/Compose (Tasks 0.1–0.8), React Native (Task 0.10), WebView/HTML5 and Adobe AIR (Task 0.11), and embedded renderers with their own viewport/density contract, such as game engines and vector/animation renderers (Task 0.12). An app whose primary UI is Flutter, Unity or another game engine is reported as not covered (Task 0.0); when a native host embeds such an engine, the host's viewport/density handoff to it is covered by Task 0.12.
- **Provenance self-gates the Amazon-specific rules:** they fire only when the corresponding API is present in the code, so a third-party app gets only universal findings.
- **Findings are described, not graded:** each carries Impact, Canvases affected, Reachability and Confidence, and the list is sorted by them (no severity labels, no score).

> **Primary target is FireTV** (density proportional to resolution → **Regime B**). The generic Android TV / Regime-A material is retained so nothing is missed if it becomes relevant, not because it is the main case. FireTV RN apps are **also Regime B** — RN style numbers are dp, so they scale with density exactly like native dp; only values authored in 1080p pixels (and not converted) break.

## Common Mistakes

| Pitfall | What to do instead |
|---|---|
| Recommending `values-sw*/` buckets or window size classes for a Fire TV app | Fix the raw-px code values: express them in dp, or convert through the live density (Regime B) |
| Flagging fixed dp sizes/offsets or raw React Native numbers as per-canvas defects | Flag only wrong-unit values, or absolute Y in a window whose dp height differs from the full-screen canvas |
| Wrapping dp-authored React Native values in a 1080p-UX-px helper | Leave dp values alone (wrapping halves them); convert only values authored in UX px |
| Flagging a WebView stage scaled by `innerWidth/1920`, or a missing viewport meta | Treat viewport-relative scaling as correct; flag physical px used as CSS px, panel resolution, and rounded `devicePixelRatio` |
| Sizing UI from `Display.Mode` / `getSupportedModes` (the panel), or from `getRealSize` / `getRealMetrics` in an overlay, partial or multi-window UI | Size from the window (`getCurrentWindowMetrics`, `resources.displayMetrics`, `Configuration`) |
| Assuming an old-looking code path is dead | Report it as `gated` and name the gate, unless the caller declared it non-shipping |
| Marking a hardcoded 1080p fallback `latent` because a setting or service normally overrides it | Report it `live` unless the provisioned value is shown to be canvas-correct; set Confidence `needs on-device confirmation` when it can't be seen |
| Auditing only the app module | Run the reachability-driven dependency scan (Task 0.9) over UI-rendering dependencies |
| Emitting Amazon-specific findings on a third-party app | Apply rule-level self-gating (Task 0.0) and recommend the generic equivalent |

## Workflow

1. Take the package path (see Input) and confirm the app module(s) to scan.
2. Load the reference documents listed below with `read_document`, the hub first.
3. Run Tasks 0.0 to 0.12 in order; Task 0.0 decides which later tasks apply.
4. Write the report in the Output Format, tag every finding with the Finding Attributes, and follow the Behavior Rules.

### Input

You will receive a **package path**. If the user provides a broader workspace, identify the app module(s) and confirm before scanning.

### Reference documents

Load the reference detail through `read_document` before scanning, and apply its rules. Pass each filename unchanged as `document_uri`:

1. **`fos_native_scalable_ui_audit_rules.md`** — the primary rulebook **hub**: the **two scaling regimes** (§2.1 — determines whether resource qualifiers work at all), the Fire TV canvas table (§2), the 960×540 dp rule, resource qualifiers, the scaling contract, and the decision flow. Read it first. Section numbers are continuous across the rulebook set below, so a cross-reference like §3.1 or §6.7 lives in one of the two focused docs:
   - **`fos_native_scalable_ui_code_red_flags.md`** — §3 hard code-review red flags (incl. the code-side bare-int, fractional-density rounding, and absolute-Y classes), §11 the anti-pattern checklist, §13 references. Read alongside the hub for any code scan.
   - **`fos_native_scalable_ui_compose_views.md`** — §6 Compose-for-TV scaling patterns, §7 Views/XML, §8 drawables, §9 manifest, §10 video surfaces. Read when auditing Compose/View sizing.
2. **`fos_native_scalable_ui_react_native.md`** — for **React Native**-authored apps (`.tsx`/`.jsx`, `StyleSheet.create`): why RN style numbers are dp and therefore already canvas-correct on Fire TV (Regime B), the 1080p-UX-px→dp conversion helper pattern (`REFERENCE_HEIGHT=1080` — a constant ×0.5 on Fire TV), RN red flags (unconverted 1080p-UX-px values, values that are clearly 1080p pixels, fixed image-decode widths, image memory, resize-before-bundle), false-positive guards, and the generic (non-Amazon) RN SOPs (`PixelRatio`, size-matters, responsive-screen). **Read this only when Task 0.0 detects an RN app.** Its generic §5 SOPs apply to every RN app; its Amazon-internal parts are 1P-gated — on a 3P RN app, judge the app's *own* units (dp, or px converted by its own helper) by the same wrong-unit principle and skip the Amazon-branded specifics.
3. **`fos_native_scalable_ui_msa_image_requests.md`** — FireTV MSA/SICS image-request construction (token vocabulary, dimension table, scale ratio, low-mem clamp-down, FR-hero specifics). **Amazon-1P material, and it ships only in the internal profile** — if `read_document` cannot load it (external/3P build), that is expected: Task 0.4 operates on the app's own CDN resize params instead. Apply this reference only when MSA/SICS patterns are actually detected (see Task 0.0 provenance + the self-gating rule below).
4. **`fos_native_scalable_ui_webview_air.md`** — for **WebView/HTML5** and **Adobe AIR** primary UIs: detection, the measured Fire TV WebView metrics (CSS viewport ≈960×540 on every canvas, `devicePixelRatio` = density, native `getRealSize` = canvas, `Display.Mode` = panel), what breaks (physical px used as CSS px, panel resolution, quantized `devicePixelRatio`, unscaled 1920 stages, AIR `Capabilities`/`NO_SCALE`), and what must NOT be flagged (viewport-relative scaling, missing viewport meta). **Read this only when Task 0.0 detects a WebView/HTML5 or AIR app.**
5. **`fos_native_scalable_ui_hosted_renderers.md`** — for apps that embed a renderer with its own layout contract (game/scene engines, Lottie/Rive/vector renderers, WebView handoff, density-threshold gates): the Fire TV dp/dpi table, the normalized-viewport principle for exact-size or density-gated renderers, and what not to flag. **Read this when Task 0.12 finds an embedded renderer or a density-threshold gate.**

Then run each of the following scans. For each, report findings with file paths and line numbers.

### Task 0.0 — Determine the scaling regime (do this FIRST)

Before any other scan, determine which scaling regime the app runs in — it changes every recommendation (see `fos_native_scalable_ui_audit_rules.md` §2.1):

- **Regime B — density proportional to resolution** (every Fire TV canvas, and standard Android TV — Android's own TV density table puts TVs at ~960×540 dp): the dp canvas is ~constant (~960×540 dp) across 720p/900p/1080p/1440p; only `density` changes (1.33125 / 1.6625 / 2.0 / 2.6625 — see `fos_native_scalable_ui_audit_rules.md` §2 canvas table). `dp`/`sp`-sized UI already scales proportionally and correctly. Resource qualifiers (`values-sw*/`, window size classes) **cannot** distinguish canvases and are wasted effort. Only **raw px / values authored in 1080p pixels / physical-display-derived sizing** break (Tasks 0.2, 0.5, 0.7), plus fractional-density rounding (Task 0.2). The fix is to express the value in dp (1080p px ÷ 2) or convert through the live density.
- **Regime A — density does NOT scale with resolution** (non-proportional or misconfigured density — e.g. a 1080p UI at 160 or 240 dpi — and some non-TV form factors): dp availability grows with resolution; resource qualifiers and size classes can distinguish canvases.

How to tell (static audit): **Fire TV devices are Regime B — assume Regime B unless the code or device evidence says otherwise** (e.g. the app forces its own density, or the target is a non-Fire-TV device with a known non-proportional density), and prioritize code-side findings (0.2, 0.5, 0.7) over qualifier/dimens findings (0.3). Optional on-device check: `adb shell wm size` and `adb shell wm density` on two canvases — density ∝ resolution (e.g. 1920×1080 @ 320, 1280×720 @ 213) → Regime B.

**Also determine the UI toolkit — Android-native (XML/Kotlin/Compose) vs React Native.** Signs of RN: `package.json` depends on `react-native`; `.tsx`/`.jsx` with `StyleSheet.create`; an `App.tsx`/`index.js` RN entry; a Metro config. A FireTV RN app is **Regime B** but its sizing lives in JS, so Tasks 0.1–0.8 (XML/dimens/Kotlin/Compose) mostly do not apply — run **Task 0.10** instead (read `fos_native_scalable_ui_react_native.md`). Many FireTV RN apps are a thin shell whose UI comes from shared dependency packages, so pair Task 0.10 with the Task 0.9 dependency-chain scan.

**Also detect WebView/HTML5 and Adobe AIR primary UIs** — run **Task 0.11** (read `fos_native_scalable_ui_webview_air.md` §1 for signals):
- **WebView / HTML5 shell** — a `WebView` (`loadUrl`/`loadDataWithBaseURL`) hosting the main UI from `assets/www/`, an `index.html`, or a remote URL; hybrid frameworks (Cordova/Capacitor);
- **Adobe AIR** — `air.*` packages, an AIR app descriptor (`*-app.xml`), `libCore.so`, ActionScript/SWF.

Tasks 0.1–0.8 still apply to the native shell and any native surfaces. If a WebView's UI is a remote URL whose source is not in the repo, say so in the Summary and give web-layout findings Confidence `needs on-device confirmation`.

**Unsupported-toolkit guard.** Also check whether the PRIMARY UI is rendered by a toolkit this audit does not cover:
- **Flutter** — `pubspec.yaml`, `.dart` sources, `libflutter.so`;
- **Unity** — `UnityPlayerActivity`, `libunity.so`;
- **other game engines** (Unreal `libUE4.so`/`GameActivity`-hosted engines, Cocos2d-x, Godot, etc.).
- **Vega OS apps (React Native for Vega)** — `manifest.toml` at the project root, `@amazon-devices/react-native-kepler` or other `@amazon-devices/kepler-*` dependencies in `package.json`, and no Android `build.gradle`/`AndroidManifest.xml`. A `react-native` dependency alone does not make an app Fire OS; Vega apps are not covered by this audit yet.

If one of these is the primary UI, the report must state **"Primary UI toolkit <X> is not covered by this audit — results do not reflect UI scaling readiness"** in the Summary, and the Summary of findings must give counts **only for the native surfaces actually audited**, explicitly labelled as such (e.g. "Counts cover native settings/dialog surfaces only"). Still audit any native Android surfaces present (settings screens, dialogs, launcher banner/icons), labelled as covering only those surfaces. This prevents a false "no issues" result on an app whose real UI was never scanned.

**Also determine app provenance — Amazon-1P vs 3P/generic — to set the audit lens.** This decides whether Amazon-specific rules (MSA/SICS image construction, internal RN helpers) are in scope. The scaling *physics* are identical for 1P and 3P and always apply — provenance only gates the Amazon-branded mechanisms.

Classify from a **composite signal**, strongest first — do NOT rely on package name alone (it both under- and over-detects: Amazon-owned apps ship 3P-style ids like `tv.twitch.android.app`/`com.audible.application`, and a `com.amazon.*` app that never touches MSA would draw spurious Amazon findings):

1. **Build system (strongest).** An Amazon-internal build workspace → **Amazon-1P**. Plain Gradle/AGP-only with no internal-build markers → leans **3P**.
2. **Internal dependencies.** Internal npm deps (RN), imports of internal-only Amazon platform frameworks, internal Maven deps, or the internal image stack (MSA/SICS) → **Amazon-1P**. **Do NOT count Amazon PUBLIC SDK namespaces** — 3P apps routinely import them: `com.amazon.device.iap`, `com.amazon.device.ads`, `com.amazon.device.messaging`, `com.amazon.device.drm`, the Amazon Appstore SDK, and the public Fire TV integration SDKs (`com.amazon.android.*`). A generic `com.amazon.*` import is not a 1P signal by itself.
3. **applicationId / namespace prefix (hint only).** `com.amazon.*` nudges toward 1P but never decides on its own.

**Any one strong signal (1 or 2) → treat as Amazon-1P.** If only the weak hint (3) is present, or signals conflict, default to **3P/generic** and lean on rule-level self-gating (below). **An explicit caller declaration overrides auto-detection** — if the user says the app is third-party (or first-party), honor that and note it.

**Caller context — known non-shipping surfaces (optional).** Alongside the provenance override, the caller MAY declare surfaces or paths that are known-deprecated or not shipping (e.g. "UI path X is deprecated", "module Y is not shipped", "feature flag Z is permanently off"). Record each declaration verbatim in the report. A finding whose **only** reachable surface is a caller-declared non-shipping path is still reported, but in the separate **"Not on a shipping path (per caller)"** section (location + one line) — it is excluded from the Summary-of-findings counts and from the main sorted list. A finding that is also reachable from any other surface stays in the main list. **Without caller input, never assume a path is dead:** report it with Reachability `gated` and name the gate (feature flag / A/B experiment / alternate UI path / config / account state). Independently of caller input, whenever a finding's surface is visibly behind a feature flag, A/B experiment, or alternate UI path, name that gate in the finding (Reachability `gated`). Caller declarations change only where a finding is reported, never whether it is detected.

**Rule-level self-gating is the real safety net (independent of the mode label):** every Amazon-specific rule fires ONLY if its API is actually present in the code — MSA/SICS checks (Task 0.4, the MSA reference) fire only when MSA/SICS image-URL patterns exist; internal-RN-helper rules (Task 0.10) fire only when the internal RN scaler helpers exist. (The concrete host/token/style-code patterns and the internal RN helper names are enumerated only in the internal-profile MSA and RN references, so nothing internal is restated in this external file.) So a 3P app gets zero spurious Amazon findings even when provenance is ambiguous, and a 1P app that happens not to use MSA is not dinged for it.

In **3P/generic mode**, keep every universal rule (Tasks 0.1–0.9 — including Task 0.4's universal canvas-blind-request check; only its MSA/SICS sub-rules are 1P-gated — and Task 0.10's generic §5 SOPs); the Amazon-branded mechanisms simply read *n/a — not an Amazon-stack app* instead of producing findings. Recommend the generic equivalents (plain dp/sp; RN `PixelRatio`; a plain dp/density conversion utility) rather than internal ones.

Report the regime, the toolkit, AND the provenance mode (with the signals that decided it), and route the rest of the audit accordingly.

### Task 0.1 — Raster Asset Inventory

Scan `res/drawable-*` and `res/mipmap-*` directories for raster files (PNG, JPEG, WebP, GIF).

Report:
- Total count of raster files, grouped by density bucket
- Which density buckets are present vs. missing (expected for Fire TV: `xhdpi` (320 dpi, 1080p) + `xxhdpi` (selected for the 426-dpi 1440p canvas); `xxxhdpi` is optional — only for 4K-at-640-dpi devices; the 213/266-dpi canvases (720p/900p) pick from `tvdpi`/`hdpi`/`xhdpi`)
- Icons that are candidates for vector conversion (non-photographic, simple shapes)
- Assets that exist in only one density bucket — they still scale, but are blurry when upscaled or waste decode memory when downscaled; Impact `memory/perf` by default (`hygiene` if the asset is small enough that blur/memory is negligible), not `visible break`
- Any assets in `drawable/` (no qualifier) that should have density variants

### Task 0.2 — Hardcoded Pixel Values (incl. code-side bare-int — the highest-miss category)

Scan for `px` literals and raw pixel usage. **The code-side bare-int cases below are the #1 miss** — a bare `int` is pixels by API contract, has no `px`/`dp` suffix to grep for, and lives in `.kt`/`.java` not `res/`, so suffix greps and dimens audits will not find it. You must read the view/presenter code.

- XML layouts: any `android:layout_*`, `android:padding*`, `android:margin*`, `android:textSize` using `px` units
- Java/Kotlin — **bare-int sizing (read the code, don't just grep):** `LayoutParams(int, int)` and assignments to `LayoutParams.height/width`, `setMargins(...)`, `MarginLayoutParams` fields, `setPadding(int,...)`, `view.translationX/Y`, `scrollBy/scrollTo`, `Canvas.draw*()` with unscaled floats, `TypedValue.COMPLEX_UNIT_PX` usage
- **Animations / transforms:** `ValueAnimator`/`ObjectAnimator` int/float pixel ranges, translation-distance constants, custom interpolator distances in raw px, and mismatches where a translation is in dp but the moved element is sized in raw px (or vice-versa)
- Custom Views: `onMeasure`/`onDraw`/`onLayout` methods using raw pixel math without density conversion
- **Single-canvas-calibrated constants:** any int constant that was tuned for one resolution (e.g. `ROW_HEIGHT = 1025`) — flag it even without a `px` suffix; it will be wrong on every other canvas
- **Absolute vertical positioning (the absolute-Y-calibrated-for-one-window-height class):** a **raw-px** absolute Y position — `view.setY(...)`, `translationY`, a top-margin/offset constant, an anchored `y=` in code, or a `Y` coordinate emitted by a code-gen layout — is always a finding (it does not scale with density) — Impact `visible break` when it clips or overlaps on a nameable rendered surface, otherwise `layout drift`; Reachability per Output Format (`live` / `gated` / `latent`). A **fixed-dp** absolute Y is **not** a finding in a full-screen 16:9 activity: every Fire TV canvas is ~540 dp tall (720/1.33125 = 540.8 dp; 900/1.6625 = 541.4 dp; 1080/2.0 = 540 dp; 1440/2.6625 = 540.8 dp), so a fixed-dp Y is the same fraction of the screen on all of them. Flag fixed-dp absolute Y **only where the window's dp height genuinely differs** from that canvas: non-16:9 or fixed-pixel-height overlay windows, multi-window/PiP, a SurfaceFlinger `max_graphics_width` clamp on low-memory devices (e.g. a 1280-wide clamp on a 1920 surface), misconfigured density, or Regime-A devices. There, a Y calibrated for one window height clips off the bottom or **overlaps the row/element beneath it**.
- **Fractional-density rounding (720p = 1.33125, 900p = 1.6625, 1440p = 2.6625):** flag
  - integer density math — `densityDpi / 160` as `int` (= 1 at 213 and 266 dpi, 2 at 426) → 25–40% undersize; any `int` density/scale variable;
  - `(int)(dp * density)` / `.toInt()` truncation where rounding is intended — note `getDimensionPixelSize` rounds (min 1 px) while `getDimensionPixelOffset` truncates; mixing them across a layout gives off-by-one gaps;
  - per-item rounding accumulating across N tiles in a fixed-width row (N × rounded tile + gaps ≠ rounded row width) → the last item clips or a gap appears; compute positions from the unrounded running sum instead;
  - fixed-height `TextView`s/containers (dp height) holding `sp` text — line height rounds differently at 1.6625 and descenders clip; prefer `wrap_content`/min-height;
  - 1 dp hairlines/dividers/focus borders that render 1 px on some rows and 2 px on others (1.33/1.66 px) — use a px-snapped stroke or `Math.max(1, round(...))`;
  - **abutting draw operations at a computed fractional boundary** — two shapes that share an edge at `size × ratio` (e.g. `drawRect(size = Size(w, h * ratio))` followed by `drawRect(topLeft = Offset(0f, h * ratio), …)` in Compose `DrawScope`, or the same in View `onDraw`/`Canvas`). At density 2.0 the boundary is usually a whole pixel; at 1.33125/1.6625/2.6625 it is not, both edges anti-alias and the content behind shows through as a 1 px seam line. Fix: snap the shared boundary to a whole pixel (`round`/`floor`), overlap the shapes by 1 px, or draw a single shape/gradient. Impact `layout drift` (name the surface where the line appears). Not a finding when the ratio × every Fire TV canvas height is an integer, or the boundary is already snapped.

  Impact: rounding that **clips visible content** = `visible break`; rounding that **accumulates** across N items or mixes truncating and rounding values in the same layout math without clipping = `layout drift`; an **isolated** off-by-one-px truncation/rounding difference (one value, nothing accumulates, nothing clips) = `hygiene`.

Report each occurrence with file:line and the hardcoded value. In Regime B, prioritize these over Task 0.3 findings.

### Task 0.3 — Dimens Usage Audit

> **Regime note:** in Regime B (Task 0.0) `values-sw*/` overrides never fire and window size classes are constant per canvas — a missing `values-sw720dp/` is NOT a finding there. Report dimens hygiene (semantic names, extracting inline literals) but do not recommend authoring `sw*/w*` buckets in Regime B. This task's qualifier findings apply only in Regime A, and are at most `layout drift` there.

Analyze dimension resource usage:

- Does `res/values/dimens.xml` exist? How many entries?
- Are dimension names semantic (e.g., `card_width_browse`) or generic (e.g., `margin_16`)?
- Do `values-sw540dp/`, `values-sw720dp/`, or `values-sw1080dp/` overrides exist?
- Are there inline dimension literals in XML layouts (e.g., `android:layout_width="200dp"`) that should be extracted to `@dimen/`?
- Count of unique dp values used across all layouts (indicator of dimension sprawl)

### Task 0.4 — Image Request Call Sites

Find all locations where remote images are requested from a CDN. The universal question — *is the requested pixel size derived from the canvas, or hardcoded?* — applies to any CDN (1P or 3P). The MSA/SICS reference `fos_native_scalable_ui_msa_image_requests.md` is **Amazon-1P and self-gating**: apply it only if MSA/SICS patterns are actually present (see Task 0.0). The concrete token/host/style-code vocabulary lives only in that internal-profile reference. For a 3P app on its own CDN, flag the same defect (canvas-blind request dimensions) using that CDN's own resize params, and skip the MSA reference.

- Search for CDN image-URL patterns that encode requested size/quality/format in the URL (the app's own CDN resize params). For an Amazon MSA/SICS app, the concrete host and style-code patterns to grep are enumerated in the internal MSA reference.
- Search for image loading calls: Glide (`load()`, `override()`), Picasso, Coil, or custom image loaders
- For each call site, determine:
  - Are dimensions hardcoded, or computed from the slot's dp × density (equivalently 1080p UX px × scale ratio, scale = density / 2.0)?
  - Is quality explicitly set? (Look for QL/PQ style codes)
  - Is format specified? (FMwebp, FMavif)
  - **Does the request cover the largest size the image is displayed at?** If the view grows after load — focus scale/zoom, `graphicsLayer`/`scaleX`/`scaleY`, scale animators, a hero/expanded state — a request sized from the resting layout makes the focused state an upscale of a smaller bitmap, so it looks soft (more visible on 4K panels that upscale a 1080p UI). Request at resting size × the maximum scale factor, rounded up, keeping the canvas term (dp × density × scale). Check the **decode** size too: loaders that size the decode from the view's layout bounds (Coil `AsyncImage` with a bare URL, Glide's default target sizing) shrink a larger download back to the resting size because scale transforms don't change layout — pass an explicit decode size (e.g. Coil `ImageRequest.size(...)`, Glide `override(...)`). Impact `memory/perf` (under-decode blur); Canvases affected: all, including 1080p — say it is not a reduced-canvas regression. State the memory trade-off per image (w × h × 4 bytes) and whether the image cache is budget-bounded. Not a finding when the request already includes the focus scale, the view does not scale, or the size is deliberately capped by a documented memory limit.

Report each call site with file:line and whether it currently accounts for canvas resolution.

### Task 0.5 — Resolution/Density Assumptions

Find code that makes assumptions about fixed resolution or density:

- `DisplayMetrics.widthPixels` or `heightPixels` used for branching (if/switch on pixel values)
- `DisplayMetrics.densityDpi` compared to hardcoded values
- Hardcoded resolution constants (1920, 1080, 720, 3840, 2160)
- `Resources.getDisplayMetrics().density` stored as a constant rather than read dynamically
- `Configuration.screenWidthDp` or `screenHeightDp` compared to hardcoded thresholds
- **Physical-display-derived sizing:** `Display.getRealSize`, `Display.getRealMetrics`, `Display.Mode.getPhysicalWidth/getPhysicalHeight`, and `Display.getSupportedModes` used to size UI. On a 4K-panel device running a 1080p UI, `Display.Mode` / `getSupportedModes` report the panel (3840×2160) — UI sized from them is 2× too large. `getRealSize`/`getRealMetrics` report the full display at the UI canvas, not the panel: a finding only when UI should follow its window (overlay or partial window, PiP, multi-window), not a 2× error. Rule: size UI from the **window** (`WindowManager.getCurrentWindowMetrics`, `resources.displayMetrics`, `Configuration`), never from the physical display mode (that is for video-surface/mode selection only).
- **Density-threshold gates:** `densityDpi >= 280`, `density >= 2`, "HD" layout/asset switches keyed on a dpi bucket — Fire TV's fractional densities (1.33125 / 1.6625 / 2.6625) land in unexpected buckets. See Task 0.12.
- Pinning an Activity to `DisplayMetrics.DENSITY_DEVICE_STABLE` is correct for native views; check separately what density/size that context hands to any embedded renderer (Task 0.12).

### Task 0.6 — Platform Scale Factor Integration

Assess how the app detects and uses the display density/scale factor:

- Is `DisplayMetrics.density` or equivalent read anywhere?
- Is there a centralized utility for dp-to-px conversion, or is it scattered?
- Is there any feature flag or config check related to resolution/scalable UI?
- For image requests: is scale factor used when computing request dimensions?
- Does the app handle `onConfigurationChanged` for density/size changes? Is the scale factor cached in a static / process-lifetime singleton (stale after a `wm` or density change)?

When recommending a canvas-scaling utility, define the factor: **scale = density / 2.0** (≈ canvas width px / 1920 on Fire TV; within about 0.2% at 720p/900p, so prefer the density form) converts a 1080p-px value to the current canvas. Converting via dp (`TypedValue.applyDimension(COMPLEX_UNIT_DIP, …)`, `getDimensionPixelSize`, Compose `.dp.toPx()`) is equivalent and preferred; re-read it on configuration change rather than caching it.

### Task 0.7 — Compose & Code-Generated Layouts and Animations

Sizing that lives in Kotlin (Compose or imperative view code) is where single-canvas defects hide — no XML/dimens/qualifier audit reaches them (see `fos_native_scalable_ui_compose_views.md` §6.7). Scan composables and view code for:

- **Dimensions computed in raw px** inside a composable (reading `LocalDensity` only to multiply out to pixels for a `Canvas` draw or `Modifier.size` in px) instead of `dp`/`sp` or a threaded canvas scale factor
- **Fixed `Dp` values are NOT a finding in Regime B** — a fixed `Dp` is a fixed fraction of the ~960×540 dp canvas on every Fire TV canvas, which is correct. Flag a `Dp` literal only when it is really a **1080p pixel value written as dp** (e.g. `1920.dp`, `1080.dp`, widths > 960 dp, heights > 540 dp — convert as px ÷ 2). **Absolute vertical position (the absolute-Y-calibrated-for-one-window-height class):** a fixed-`Dp` `Modifier.offset(y = ...)` / `graphicsLayer { translationY = ... }` / top inset / `Y` coordinate is fine in a full-screen 16:9 window (~540 dp tall on every canvas); flag it only where the window's dp height genuinely differs (fixed-px-height overlay/non-16:9 window, PiP/multi-window, SurfaceFlinger `max_graphics_width` clamp, misconfigured density, Regime A — see Task 0.2). A raw-px absolute Y is always a finding.
- **`Canvas` / `DrawScope`** draws (`drawRect`, `drawCircle`, `drawLine`, stroke widths, offsets) using literal floats not derived from a canvas-aware unit
- **Animation target values** — `animateDpAsState`/`animateFloatAsState` targets, `offset`/`translation` animations, transition distances — in raw px (or 1080p px written as `Dp`)
- **Scale-transform shortcuts** — a `graphicsLayer`/`scale(...)` wrapper used to "resize" content instead of threading density into the values (blurs raster, desyncs focus/hit geometry). Flag as a fix that should be re-done by threading the scale factor.

Reference defect class: a Compose page-indicator sized in raw px, correct only on the calibrated canvas; fixed by threading canvas density into the size computation, not by a scale transform. Report each site with file:line, the current unit, and whether it threads a canvas-aware scale factor.

### Task 0.8 — Z-order / overlap heuristic (LOW-CONFIDENCE — resolution-dependent z-order/overlap class)

A resolution-dependent defect distinct from raw-px sizing: an element carrying explicit **z-order metadata** (`z-index`, `android:elevation`/`setElevation`, `translationZ`, Compose `Modifier.zIndex(...)`, `View.setZ`, a code-gen scene node's `z=` field, or explicit draw-order) is painted **on top of a sibling row/element** instead of flowing beside it. When the two elements are positioned with units that scale differently across canvases (one in dp/sp, one in raw px or 1080p-calibrated px; or an absolute Y in a window whose dp height differs — see the Task 0.2 vertical-positioning check), the gap between them changes per resolution and the higher-z element **overlaps and occludes** the lower one — classically **text overlapping a timeline/row beneath it at 720p** while looking fine at 1080p.

This is a **heuristic, low-confidence** scan — z-order alone is not a defect (it is often intentional layering). Flag a site only when BOTH hold, and mark it explicitly as *needs-visual-confirmation*:
- an element sets a raised z-order / elevation / explicit paint-over-sibling relationship, AND
- its position or the sibling's position relies on a raw-px offset (or a fixed-dp offset inside a window whose dp height differs, per Task 0.2) rather than a shared dp/proportional layout — so their relative spacing is resolution-dependent.

Search for: `zIndex`, `z-index`, `setZ(`, `translationZ`, `android:elevation`, `setElevation`, `z=` in code-gen scene/layout metadata, and manual draw-order overrides, then cross-reference each against the vertical-positioning findings from Task 0.2/0.7. Report each candidate with file:line, the sibling it may occlude, the canvas where overlap is most likely (usually the lowest-density canvas, 720p, where raw-px elements are largest relative to the ~540 dp canvas; or a clamped/non-16:9 window), and a **LOW-confidence** tag (finding Confidence = `needs on-device confirmation`) with the note that on-device visual confirmation at 720p is required.

### Task 0.9 — Dependency-chain UI scan (reachability-driven — the out-of-scope-dependency miss)

An in-package scan is **structurally blind to UI rendered by dependency packages.** An app module can look clean while its most user-visible surfaces — rendered entirely by a code-gen UI dependency, a shared render runtime, or a shared image library pulled from the version set — are badly non-scalable. Reference defect class **out-of-scope dependency (raw-px canvas in a UI-rendering dependency)**: a live EPG/detail surface whose scenes are rendered by a dependency that hardcodes a raw-pixel 1920×1080 canvas; the app-module audit never saw it because it never scanned the dependency. Note this is a **coverage** miss, not a rule miss — the audit already flags raw-px 1920×1080 (Task 0.2/0.5); it simply never scanned the package the defect lives in.

Do this pass **reachability-driven, not by ownership** — scan only the deps that the app's live surfaces actually route into, and do NOT get bogged down in deprecated code paths:

1. **Enumerate UI-rendering dependencies** in the version set / `Config` (or `package.json` for RN): code-gen scene/layout packages, shared render runtimes/view toolkits, shared image-loading libraries, and shared design-system packages. Ignore pure-logic/data deps.
2. **Establish reachability — LIVE vs DEPRECATED — by evidence, not by name.** Package/class names can mislead (a deprecated-sounding name may be the live renderer if a host team repurposed it; a modern-sounding one may be unshipped). Weigh: (a) wired entry points from the app (Activity themes, fragment hosts, intent-filters that actually launch, import counts in live packages); (b) **open tickets are strong evidence of a live path** — QA files against shipping UI, so an open defect reproducing on current production devices means that path is live; (c) whether a "next-gen"/replacement surface is actually launched (has an intent-filter / is not weblab-gated-off) or is future/unshipped. Treat unlaunched replacements and unreferenced code as out of scope.
3. **Scan the reachable dependency packages** with Tasks 0.1–0.8, pulling their sources into the workspace (for a 3P app, the app's own shared UI library sources).
   For a code-gen UI dep, also find **the render runtime that consumes its output** — the actual fix site for a raw-px authored canvas is usually the runtime's layout/measure path (does it apply a surface-fit scale, or lay content out at authored px?), not the generated files.
4. **Report dependency findings in their own section**, each tagged with the owning package + workspace/HEAD, the reachability evidence that it is live, and whether it is self-remediable by the app team or must be fixed/escalated in the dependency.

### Task 0.10 — React Native sizing (RUN ONLY for RN-authored apps; read `fos_native_scalable_ui_react_native.md` first)

For apps whose UI is React Native (detected in Task 0.0), Tasks 0.1–0.8 target the wrong artifacts — RN has no XML, no `dimens.xml`, no resource qualifiers, and its sizing is JS numbers in `StyleSheet.create`. This task is the RN equivalent of Tasks 0.2/0.4/0.6/0.7 combined.

**RN units are dp.** RN `StyleSheet` numbers and `Dimensions`/`useWindowDimensions` values are density-independent pixels on Android. On Fire TV (Regime B) the window is ≈960×540 dp on **every** canvas, so a raw RN number is already the same fraction of the screen at 720p, 900p, 1080p and 1440p — **raw RN numbers are NOT per-canvas defects.** A common 1080p-UX-px helper, `PixelRatio.roundToNearestPixel(uxUnit × (window.height / 1080))`, evaluates to a **constant ×0.5** on Fire TV (540 / 1080): it is a **unit conversion** for designs authored in 1080p UX pixels (1080p px ÷ 2 = dp), not a per-canvas scaler. It only acts as a proportional scaler on Regime-A devices, where the dp window height varies. For a module authored in 1080p UX px that converts through such a helper, the defect is **"a UX-px value not converted"** (renders 2× too large on every canvas), not "a number not wrapped".

Grep `StyleSheet.create`, `PixelRatio`, `Dimensions.get`, `useWindowDimensions`, then read the `.tsx`/`.ts` style objects (this is code — there is no `px`/`dp` suffix to grep). First establish the **authoring unit** of each module: does it convert UX px through a helper, or author directly in dp?

Flag:
- **Raw numbers that are clearly 1080p pixels** — `1920`, `1080`, widths > 960, heights > 540, or values matching a 1080p mock in px — written as RN (dp) numbers. Fix: convert (px ÷ 2, or the module's own conversion helper).
- **Unconverted UX-px values in a UX-px-authored module** — a raw number sitting **next to** helper-converted values in the same layout/style object (mixed units: the raw one is 2× its siblings). An unconverted `fontSize` counts.
- **Raw absolute vertical offsets** (`top`, `marginTop`, `translateY`, absolute-position Y) — the absolute-Y class in RN — only when the value is a 1080p-px value, or the RN surface lives in a window whose dp height differs (fixed-px-height overlay, PiP, SurfaceFlinger clamp, Regime A). A dp Y in a full-screen 16:9 window is fine.
- **Fixed image-decode width in CDN URL helpers** — a helper that bakes a hardcoded size into a remote image URL regardless of canvas (e.g. a `CW_IMAGE_WIDTH=336` constant, or a fixed size tag in the URL). A decode width is in **physical px**, which DO change per canvas (dp × density), so a fixed one over-decodes below 1080p and under-decodes (blur) above it. Flag canvas-aware helpers that exist but are bypassed by call sites passing the constant. Impact `memory/perf` (over-decode memory / under-decode blur); a small bounded icon whose cost is negligible → `hygiene`.
- **`Dimensions.get('window')` arithmetic / resolution checks** — `width === 1920`/`height === 1080` checks never fire (the window is ≈960×540 dp): report them as **dead branches** (the intended 1080p-specific path never runs), not as resolution branching. A module-scope `Dimensions.get()` / `SCALE_RATIO` snapshot goes stale on configuration change — prefer `useWindowDimensions()` for resizable surfaces.
- **Image memory** — RN `<Image>` uses Fresco, whose bitmap cache is bounded by default (~¼ of max heap on >64 MB heaps) — not a leak, but large on low-mem devices; on image-heavy apps check for a `MemoryCacheParams` bound and view-sized decodes (`resizeMethod`, or `react-native-fast-image`; `resizeMode` only fits the decoded bitmap and doesn't shrink the decode). And resize-before-bundle: a giant asset decoded into a small view still costs full-bitmap memory.

Do NOT flag: raw numbers that are plausible dp values in a dp-authored module (e.g. `padding: 24`, `fontSize: 16`); helper-converted dims (incl. converted `fontSize`); full-canvas fills (`Dimensions.get('window').height`/`useWindowDimensions()` used directly as `minHeight`/`width`); flex/`%`/`aspectRatio`; images decoded at view size (`resizeMethod`, or fast-image's view-sized decode); small overridable inline defaults (`hygiene` at most). **Never recommend wrapping dp-authored values in a UX-px conversion helper** — that halves them. See the reference's §3 guard list. Note `PixelRatio.getFontScale()` (OS accessibility font scale) is an independent axis — usually low priority on TV.

Report each site with file:line, the current value, the module's authoring unit, and why the value is a defect (1080p px / unconverted UX px / mixed / dead branch). Do **not** use a wrapped-vs-raw ratio as a readiness gauge, and do not report unwrapped dp as a `visible break`. Because RN app shells are usually thin, run this **together with Task 0.9** over the shared UI dependency packages, not just the app root.

### Task 0.11 — WebView/HTML5 & Adobe AIR stage sizing (RUN ONLY for web/AIR primary UIs; read `fos_native_scalable_ui_webview_air.md` first)

The Fire TV WebView reports a CSS viewport of ≈960×540 on **every** canvas, with `devicePixelRatio` = density (1.33125 / 1.6625 / 2.0 / 2.6625). CSS px are therefore dp: viewport-relative layout already scales correctly, and a 1920×1080 design stage scaled by `innerWidth/1920` (or `screen.width/1920`) is **correct** on all canvases. What breaks is mixing units.

Grep the bundled HTML/JS/CSS and the native shell for `devicePixelRatio`, `screen.width`, `innerWidth`, `1920`, `1080`, `scale(`, `-webkit-min-device-pixel-ratio`, `min-resolution`, `meta name="viewport"`, `addJavascriptInterface`, `getRealSize`, `getRealMetrics`, `widthPixels`, `getMode`, `getSupportedModes`, `setInitialScale`, `setUseWideViewPort`; for AIR: `Capabilities.screenResolution`, `screenDPI`, `stageWidth`, `scaleMode`, `NO_SCALE`, `Event.RESIZE`, `StageWebView`.

Flag (rules and Impact in the reference §3–§4):
- physical px used as CSS px (`screen.width × devicePixelRatio`, bridged `getRealSize`/`widthPixels`);
- panel resolution used for layout (bridged `Display.Mode` / `getSupportedModes()`);
- quantized or hardcoded `devicePixelRatio` driving layout (`Math.round(dpr)`, `dpr === 2`, `-webkit-min-device-pixel-ratio: 2` layout rules);
- a fixed 1920×1080 stage with no viewport-derived scale (breaks on every canvas, including 1080p — say so);
- an explicit fixed viewport width / `setInitialScale` derived from physical width;
- image request widths from an assumed dpr or physical px;
- AIR: layout from `Capabilities.screenResolutionX/Y`/`screenDPI`, `NO_SCALE` with 1920-authored content and no manual scale, hardcoded 1920/1080 coordinates, no `Event.RESIZE` handling (AIR findings: Confidence `needs on-device confirmation`).

Do NOT flag: viewport-relative scaling (`innerWidth/1920`, `screen.width/1920`, `vw`/`vh`, flex/grid/%); a missing viewport meta or `width=device-width`; `devicePixelRatio` used only for image resolution; AIR layout from `stageWidth/stageHeight` with resize handling.

Report each site with file:line, the expression, the measured value it reads on Fire TV, and the per-canvas result (e.g. "`screen.width*devicePixelRatio` = 1600 at 900p → stage 1.66× the viewport").

### Task 0.12 — Hosted renderer viewport & density contracts (run when the app embeds a renderer; read `fos_native_scalable_ui_hosted_renderers.md`)

Some UI is drawn by an embedded renderer with its **own** layout contract — a canonical design size (often matched exactly) and/or density thresholds. If the host passes raw device px and the real density, that contract usually holds only at 1080p, and on other canvases the renderer picks the wrong layout or renders **nothing**. This is a whole-surface failure that no XML/dimens/Compose scan sees, because the defect is the *handoff*, not a value inside the app's own layouts.

Detect: game/scene engine hosts (design-resolution and scale-mode setters), Lottie/Rive/SVG/vector renderers, WebView handoff (see Task 0.11), and any density-threshold gate (`densityDpi >= N`, `density >= 2`, `dpr >= 2`).

For each renderer, trace what the host reports — window/viewport size (px or dp, fixed or measured), dpi/density (real, stable, or normalized), and any scaling/viewport-spec hook — and check it against the renderer's contract using the canvas table in the reference (720p 213 dpi / 900p 266 / 1080p 320 / 1440p 426). Flag:
- a fixed-px host window whose dp size matches the renderer's canonical size only at density 2.0 (e.g. a 1920×400 px overlay = 960×200 dp only at 320 dpi);
- the real/stable device dpi handed to a renderer that gates on a dpi threshold (e.g. dpi ≥ 280 — never met at 720p/900p) without a normalizing scale mode or dpi override;
- density-threshold gates that select layout.

Impact `visible break` when the renderer can fail to inflate or picks a layout that clips (name the surface, e.g. "the embedded overlay does not render on 720p/900p/1440p"); otherwise `layout drift`. **Provisioned values are not a mitigation:** if the size/dpi comes from a setting, config, or service whose provisioned value is itself the 1080p constant (or its source is outside the repo), treat it as `live` and set Confidence `needs on-device confirmation` — do not downgrade a fixed fallback to `latent` on the assumption that provisioning fixes it. Server-served content may be out of repo, but the renderer's documented contract is known — judge the host against it.

Do NOT flag: hosts that present the renderer a canonical viewport and let it scale to the real window (or override the reported dpi to a value that passes its gate), windows sized in dp and clamped to the canvas, or density used only for asset resolution.

---

## Output Format

Generate a markdown report with this structure:

```markdown
# Scalable UI Audit Report

**Package:** [name]
**Path:** [path]
**Date:** [date]
**Auditor:** AI Agent (amazon-devices-scalable-ui-audit)

## Summary

**Scaling regime:** [Regime A / Regime B] (from Task 0.0)
**UI toolkit:** [Android-native (XML/Kotlin/Compose) / React Native / WebView/HTML5 (bundled / remote URL) / Adobe AIR / unsupported: <X>] (from Task 0.0). If unsupported, add: "Primary UI toolkit <X> is not covered by this audit — results do not reflect UI scaling readiness."
**App provenance:** [Amazon-1P / 3P-generic] — [signals that decided it: MSA-SICS stack / plain Gradle / caller-declared] (from Task 0.0). In 3P mode the Amazon-specific rows (MSA/SICS image construction, internal RN helpers) read "n/a — not an Amazon-stack app."

| Task | Findings (count by Impact) | Effort Estimate |
|------|----------------------------|-----------------|
| 0.1 Raster Assets | ... | ... |
| 0.2 Hardcoded px (incl. code-side) | ... | ... |
| 0.3 Dimens | ... | ... |
| 0.4 Image Requests | ... | ... |
| 0.5 Resolution Assumptions | ... | ... |
| 0.6 Scale Factor Integration | ... | ... |
| 0.7 Compose / Code-Gen Layouts & Animations | ... | ... |
| 0.8 Z-order / overlap (low-confidence) | ... | ... |
| 0.9 Dependency-chain UI (reachability-driven) | ... | ... |
| 0.10 React Native sizing (RN apps only) | ... | ... |
| 0.11 WebView/HTML5 & AIR stage sizing (web/AIR apps only) | ... | ... |
| 0.12 Hosted renderer viewport & density contracts | ... | ... |

> For a React Native app, Tasks 0.1/0.3/0.7 typically read "n/a — no XML/dimens/Compose" and Task 0.10 carries the sizing findings; keep the rows for completeness. For a WebView/AIR app, Task 0.11 carries the web/AIR stage findings, but Tasks 0.1–0.8 still apply to the native shell and any native surfaces (per Task 0.0).

**Caller context:** [caller-declared non-shipping surfaces/paths, verbatim — or "none provided"] (from Task 0.0)

## Summary of findings

Counts by Impact, each split by Reachability. Count **findings** (one root-cause pattern with one fix approach = one finding, however many sites it spans — see Findings below), not sites. Exclude findings listed under "Not on a shipping path (per caller)". No numeric score.

Visible break: N (a live, b gated, c latent) · Layout drift: N (…) · Memory/perf: N (…) · Non-visual: N (…) · Hygiene: N (…)

> Example: "Visible break: 2 (2 live) · Layout drift: 9 (6 live, 2 gated, 1 latent) · Memory/perf: 3 (3 live) · Non-visual: 4 (3 live, 1 latent) · Hygiene: 5 (2 live, 3 latent)". Omit zero buckets from the parentheses.

If the primary UI toolkit is unsupported (Task 0.0 guard), first state "Primary UI toolkit <X> is not covered by this audit — results do not reflect UI scaling readiness", then give the counts labelled "native surfaces audited only: <list>".

## Findings (sorted)

One entry per finding, **sorted** by Impact (visible break → layout drift → memory/perf → non-visual → hygiene), then Reachability (live → gated → latent), then Confidence (code-confirmed → needs on-device confirmation). Group every site of one root-cause pattern into a single finding and list all of its sites; do not split one pattern across files or literal values, and do not merge distinct patterns. Number findings F1, F2, … in sorted order; the per-task sections below and the workstream mapping refer to these IDs.

| ID | Finding | Impact | Canvases affected | Reachability | Confidence | Task | Effort |
|----|---------|--------|-------------------|--------------|------------|------|--------|
| F1 | [short title] | visible break | 720p, 900p: too big; 1440p: too small | live | code-confirmed | 0.2 | S |
| F2 | ... | layout drift | ... | gated — `<flag/experiment/path name>` | needs on-device confirmation | 0.7 | M |

For each finding, then give:

- **F<n> — [title]**
  - **Impact:** [one of: visible break / layout drift / memory/perf / non-visual / hygiene]
  - **Canvases affected:** [720p / 900p / 1440p, each with direction: too big / too small / shifted / n/a; or "all canvases (including 1080p)"]
  - **Reachability:** [live — call site / rendered surface found: <where>] / [gated — <named flag / A/B experiment / alternate UI path / config / account state>] / [latent — no caller found / dead branch that ships]
  - **Confidence:** [code-confirmed / needs on-device confirmation — <what runtime state, server data, or layout could not be traced>]
  - **Site(s):** [file:line for every site of this pattern]
  - **Current value:** [literal / unit / API as written]
  - **Why it breaks:** [canvas math — e.g. "1025 px at 1080p = 512.5 dp; at 720p density 1.33125 it is 770 dp of a 540 dp canvas"]
  - **Recommended fix:** [concrete change]

## Not on a shipping path (per caller)

Only when the caller declared non-shipping surfaces (Task 0.0). One line per finding whose **only** reachable surface is a caller-declared non-shipping path: `file:line — <one-line description> — <which caller declaration applies>`. Excluded from the counts and from the sorted list above. Omit this section when the caller declared nothing.

## Detailed Findings (by task)

Per-task context (inventories, assessments, coverage notes). Reference each defect by its finding ID (F<n>) rather than restating its attributes.

### 0.1 Raster Asset Inventory
[detailed findings with file paths]

### 0.2 Hardcoded Pixel Values
[each occurrence: file:line, value, suggested fix]

### 0.3 Dimens Usage
[analysis and gaps]

### 0.4 Image Request Call Sites
[each site: file:line, current behavior, what needs to change]

### 0.5 Resolution/Density Assumptions
[each assumption: file:line, pattern, risk]

### 0.6 Platform Scale Factor Integration
[assessment of current state, gaps]

### 0.7 Compose / Code-Generated Layouts & Animations
[each site: file:line, current unit, whether it threads a canvas-aware scale factor; call out absolute vertical offsets separately from proportional sizing]

### 0.8 Z-order / Overlap (low-confidence)
[each candidate: file:line, z-order mechanism, sibling it may occlude, most-likely canvas, LOW-confidence + needs-visual-confirmation tag]

### 0.9 Dependency-Chain UI Findings
[each reachable UI-rendering dependency: package + workspace/HEAD, reachability evidence it is live, findings from Tasks 0.1–0.8, the actual fix site (runtime vs generated files), self-remediable or must escalate. Omit this section only if the app renders no UI through dependency packages.]

### 0.10 React Native Sizing
[RN apps only. Each module's authoring unit (dp, or 1080p UX px converted via the module's helper / size-matters) and where the helper is defined; each defect: file:line, value, why (1080p px / unconverted UX px / mixed units / dead `=== 1920` branch), sizing or absolute-Y; fixed image-decode widths; Fresco/image-memory posture. Include the RN dependency packages scanned (paired with 0.9). Omit if the app is not React Native.]

### 0.11 WebView/HTML5 & AIR Stage Sizing
[WebView/AIR apps only. Where the UI lives (bundled assets / remote URL — note if not scannable); how the stage is sized (CSS viewport / physical px / panel mode / assumed dpr; AIR stageWidth vs Capabilities, scaleMode); each defect: file:line, expression, which measured value it reads and the resulting per-canvas error; native-shell sizing (WebView LayoutParams, setInitialScale). Omit if the app is not WebView/AIR.]

### 0.12 Hosted Renderer Contracts
[each embedded renderer: what the host reports (size px/dp, fixed/measured; dpi real/stable/normalized; scaling hook), the renderer's contract, and the per-canvas result (e.g. "1920×400 px @213 dpi = 1442×300 dp → no canonical size matches → content fails to render"); density-threshold gates. Note where size/dpi come from provisioned settings. Omit if no embedded renderer or threshold gate.]

## Recommended Priority Order

1. [follow the sorted findings order (Impact → Reachability → Confidence); within the same Impact/Reachability, prefer lower effort first — cite finding IDs]
2. ...

## Workstream Mapping

Map findings (by ID, with Impact) to execution workstreams:
- **Workstream A (Vector Assets):** [relevant 0.1 findings]
- **Workstream B (Layouts & Dims):** [relevant 0.2 + 0.3 findings]
- **Workstream C (Image Consumption):** [relevant 0.4 + 0.5 + 0.6 findings]
- **Workstream D (Compose / Code-Gen Sizing & Animation):** [relevant 0.2 code-side + 0.7 findings]
- **Workstream E (React Native Sizing):** [relevant 0.10 findings — unconverted UX-px / 1080p-px values, mixed units, RN image-decode widths, image-memory]
- **Workstream F (Overlap / Z-order — needs visual confirmation):** [relevant 0.8 candidates]
- **Workstream G (Dependency-owned UI):** [relevant 0.9 findings, split self-remediable vs escalate-to-owner]
- **Workstream H (WebView/HTML5 & AIR Stage Sizing):** [relevant 0.11 findings]
- **Workstream I (Hosted Renderer Contracts):** [relevant 0.12 findings]
```

## Finding Attributes

Every finding carries exactly these four attributes. They are objective descriptions, not a priority grade — ordering comes from the sort rule in the Output Format.

**1. Impact** (exactly one; ordered most → least):
- **`visible break`** — content clipped or off-screen, overlapping, unreadable/unusable, or a control unreachable on at least one canvas other than the one the value was authored for. Use **only** when you can name the screen/surface and describe what the user would see break; otherwise use `layout drift` (or the applicable lower bucket). Typical causes: hardcoded px (XML or code-side bare-int), single-canvas-calibrated constants, raw-px Compose/animation values, physical-display-derived sizing, rounding that clips visible content.
- **`layout drift`** — renders, but proportions/positions/sizes differ by canvas (too big / too small / offset) without clipping. Includes accumulating fractional-density rounding that doesn't clip, cosmetic sub-dp differences (raw-px shadow/blur/stroke), and Regime-A qualifier gaps.
- **`memory/perf`** — canvas-blind image decode/request sizes, oversized buffers, wasted decode memory, blur from under-decode, missing density bucket / single-density raster, unbounded image-cache posture.
- **`non-visual`** — thresholds, scroll/prefetch distances, visibility/impression math, metrics/logging, tier/feature gating that reads display size.
- **`hygiene`** — dead/unreachable code, unused assets, inline literals that could be named dimens, generic dimen names, redundant qualifiers, icon/banner folder placement, isolated off-by-one px rounding.

**2. Canvases affected** — which of 720p / 900p / 1440p, each with a direction: too big / too small / shifted / n/a (e.g. "720p, 900p: too big; 1440p: too small"), or "all canvases (including 1080p)" when the defect is not canvas-dependent (e.g. a fixed 1920×1080 stage, UI sized from the physical display, an under-sized focus image request). A raw-px value authored at 1080p is typically too big below 1080p and too small above it.

**3. Reachability:**
- **`live`** — a call site or rendered surface was found on a shipping path (name it).
- **`gated`** — only reachable behind a named feature flag, A/B experiment, alternate UI path, config, or account state — **name the gate**. Without caller input (Task 0.0), a path that merely looks old or deprecated is `gated` (name what gates it), never assumed dead.
- **`latent`** — no caller found, or a dead branch that still ships (e.g. an unreferenced layout, a `width === 1920` branch that never fires).
- A hardcoded **fallback/default** that is normally overridden by a provisioned setting, remote config, or service is **not** `latent` unless you can show the provisioned value is canvas-correct. If the provisioning source is outside the repo or writes the same 1080p value, report `live` with Confidence `needs on-device confirmation`.

Findings whose only reachable surface is a caller-declared non-shipping path are not given a Reachability in the main list — they go to "Not on a shipping path (per caller)".

**4. Confidence:**
- **`code-confirmed`** — the defect follows directly from the code and the canvas math.
- **`needs on-device confirmation`** — depends on runtime state, server data, or layout you could not fully trace (all Task 0.8 z-order candidates are in this bucket).

## Effort Estimates

- **S:** < 1 day (single file change, straightforward conversion)
- **M:** 1-3 days (multiple files, needs testing)
- **L:** 3-5 days (cross-cutting change, refactoring needed)
- **XL:** > 5 days (architectural change, new utilities/patterns)

## Behavior Rules

- Be thorough but not noisy. Don't flag framework-internal code or generated files.
- Exclude `build/`, `.gradle/`, `node_modules/`, and test fixtures from scanning.
- For large codebases, prioritize user-facing screens (home, browse, detail, settings) over utility/background code.
- When in doubt about whether something is a problem, include it with a note explaining the uncertainty and set Confidence to `needs on-device confirmation`.
- If the package uses a custom image loading utility, trace through it to understand whether it already handles scale factor.
- **Never emit an Amazon-specific finding on an app that does not use that Amazon API** (self-gating, per Task 0.0). MSA/SICS findings require the corresponding token/import/dep to be present in the code — regardless of whether the app was classified 1P or 3P. When the mechanism is absent, recommend the generic equivalent instead of the internal one.
- For React Native apps, `node_modules/` is excluded by default — but the shared UI dependency sources (the app's own shared UI libraries for 3P) are in scope for the Task 0.9/0.10 pass; scan their `StyleSheet`s, not the app shell alone.
- Report the output file path at the end so the user can share it.

## Dependencies

This skill routes by canonical document filenames accepted by `read_document` (pass each unchanged as `document_uri`):

- `fos_native_scalable_ui_audit_rules.md`: the rulebook hub (regimes, Fire TV canvas table, qualifiers, scaling contract, decision flow).
- `fos_native_scalable_ui_code_red_flags.md`: code-review red flags, the anti-pattern checklist, and references.
- `fos_native_scalable_ui_compose_views.md`: Compose, Views/XML, drawables, manifest, and video surfaces.
- `fos_native_scalable_ui_react_native.md`: React Native apps (Task 0.10).
- `fos_native_scalable_ui_webview_air.md`: WebView/HTML5 and Adobe AIR apps (Task 0.11).
- `fos_native_scalable_ui_hosted_renderers.md`: viewport and density handoff to embedded renderers (Task 0.12).

Tools used from `amazon-devices-buildertools-mcp`: `read_document`, `list_documents`, `search_documentation`.
