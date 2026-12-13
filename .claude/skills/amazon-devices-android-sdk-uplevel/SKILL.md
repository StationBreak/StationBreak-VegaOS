---
name: "amazon-devices-android-sdk-uplevel"
description: |
  Routing guidance for assessing and upgrading a Fire TV app's Android targetSdkVersion across API 30 through 36.
  Recognizes an SDK uplevel request, decides when the domain applies, and points the agent to the
  reference detail and the guided upgrade procedure. Use when a Fire TV app developer wants to raise
  the app's target API level for a new Fire OS release.
  Trigger phrases:
  "uplevel my Fire TV app to the latest Android SDK",
  "upgrade targetSdkVersion to API 34",
  "what breaks when I target Android 15 on Fire TV",
  "migrate my app for a new Fire OS release".
  
version: "1.1.0"
tags: ["fire-os", "android", "sdk-uplevel", "targetsdkversion", "migration"]
---
# Android SDK Uplevel (Fire TV)

This skill decides when Android SDK uplevel guidance applies to a Fire TV app and routes the agent to the reference detail and the guided procedure. It carries no per-level detail or code of its own. Shared concepts live in the knowledge-base hub, each target level has a focused knowledge base, and the ordered procedure lives in the workflow named under Dependencies.

## Prerequisites

- The developer's agent has the `amazon-devices-buildertools-mcp` document tools available, since the reference detail and procedure are served through them.
- The app builds with standard Android toolchains (Gradle and the Android Gradle Plugin).
- The developer knows the app's current `targetSdkVersion` and the target level they want to reach, somewhere in the API 30 through 36 range.

## Overview

Raising a Fire TV app's `targetSdkVersion` opts the app into the behaviors of a newer Android API level, which can change how the app runs, builds, or installs. This skill is the entry point for that work. It recognizes an uplevel request, confirms the domain applies, and hands off to the detailed knowledge base and the step-by-step workflow. It does not itself describe what changed at any specific level.

## Core Concepts

- `targetSdkVersion` is the API level whose behaviors the app opts into. Raising it is the uplevel this domain covers.
- The scope is Fire TV apps moving across the API 30 through 36 range.
- The work has two parts: app-facing behavioral changes (anything that can alter runtime behavior, build, or installation) and Fire TV build-and-toolchain updates, all expressed for standard third-party Android toolchains.
- This skill is a router. Shared concepts belong in the hub, per-level reference detail belongs in the matching API knowledge base, and the ordered procedure belongs in the workflow.
- Some levels in the range introduce app-facing changes and some do not, so the target level is always looked up rather than assumed.
- A source-code match is not proof of shipped impact. Findings keep the API contract, effective artifact and runtime state, shipped-path reachability, and observed impact separate.

## Common Mistakes

| Pitfall | What to do instead |
|---|---|
| Treating the uplevel as one jump across several levels | Move one target level at a time and verify after each, following the workflow's ordered steps |
| Relying on memory for what changed at a level | Load the focused API knowledge base for that target |
| Covering only runtime behavior | Load the build-and-tooling knowledge base before changing `compileSdk` |
| Assuming every level has app-facing changes | Confirm in the focused API knowledge base, since some levels introduce none |
| Treating a source manifest or code match as proof of impact | Follow the workflow's assessment step: inspect the shipped artifact and available runtime state, trace reachability, and report each evidence layer separately |
| Treating a request, prompt parameter, or tool permission as approval to edit | Follow every confirmation gate in `upgrade_android_sdk.md`; stop and wait for explicit approval before each diff is applied |
| Loading every crossed API document at once | Load only the next level, select and finish one behavioral change at a time, then continue |

## Workflow

1. Confirm the request is an Android SDK uplevel for a Fire TV app. The trigger phrases in this skill's description are the signal to activate.
2. Load shared concepts and the document map: call `read_document` with `document_uri: "fos_native_sdk_uplevel.md"` once.
3. Load the ordered procedure: call `read_document` with `document_uri: "upgrade_android_sdk.md"` and follow its interaction contract as the authoritative sequence. At each confirmation gate, stop and wait for a new developer response; prompt inputs are not edit approval.
4. Load `fos_native_sdk_uplevel_build_tooling.md` before proposing a build-tool change. After the developer confirms the path, load exactly one document for the next target level: `fos_native_sdk_uplevel_api_30.md`, `fos_native_sdk_uplevel_api_31.md`, `fos_native_sdk_uplevel_api_32.md`, `fos_native_sdk_uplevel_api_33.md`, `fos_native_sdk_uplevel_api_34.md`, `fos_native_sdk_uplevel_api_35.md`, or `fos_native_sdk_uplevel_api_36.md`. Work through one API Reference subsection at a time.
5. Use `search_documentation` with `target_platform: {"device_os": ["fire_os"]}` only when the required topic or document is not known. If a canonical filename cannot be loaded, call `list_documents` with the same target platform and use the exact document name it returns.

## Dependencies

This skill routes by canonical document filenames accepted by `read_document`:

- `fos_native_sdk_uplevel.md`: shared concepts, cross-level examples, and the document map.
- `fos_native_sdk_uplevel_api_30.md` through `fos_native_sdk_uplevel_api_36.md`: focused reference detail for one target level per document.
- `fos_native_sdk_uplevel_build_tooling.md`: standard Gradle, AGP, JDK compatibility, and conditional dependency guidance.
- `upgrade_android_sdk.md` (workflow): the ordered, multi-step procedure for upgrading an app across API 30 through 36. Pass this filename unchanged as `document_uri` to carry out the upgrade.

Tools used from `amazon-devices-buildertools-mcp`: `read_document`, `list_documents`, `search_documentation`.
