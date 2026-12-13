---
name: "amazon-devices-vega-sdk2-api-migration"
description: |
  Migrates a Vega app off the experimental and deprecated IDL APIs that Vega SDK 2.0 removes, using
  the Vega SDK 2.0 Experimental and Deprecated API Migration Guide (vega_sdk_2_0_experimental_api_migration_guide.md).
  Use when a Vega app fails to build with Vega SDK 2.0 because an IDL package, generated apmf/iface header,
  namespace, or interface can't be found, especially one whose name contains experimental (experimental_mr33,
  experimental_vr10, experimental_control_2024_02, experimental.intl.input_method) or an unversioned
  IContentPersonalizationServer, ISubscriptionEntitlementServer, kepler_channel_server, IProgramLineupProvider,
  or TextChunk.
  Use when vega build or vega project doctor reports removed-idl-usage or deprecated-idl-usage.
  Use when an app built with an earlier SDK fails on a Vega 2.0 device with an IDL hash break exception.
  Use when a developer asks to move an app from Vega SDK 0.24 to 2.0 or to replace experimental APIs with stable ones.
  
version: "1.0.0"
tags: ["vega", "sdk", "sdk-2.0", "migration", "experimental-api", "deprecated-api", "idl", "native", "build-errors"]
---

# Vega SDK 2.0 Experimental and Deprecated API Migration

## Prerequisites

This skill requires the `amazon-devices-buildertools-mcp` MCP server. Install the MCP server in your AI agent's MCP configuration. Example:

    {
      "amazon-devices-buildertools-mcp": {
        "command": "npx",
        "args": ["-y", "@amazon-devices/amazon-devices-buildertools-mcp@latest"]
      }
    }

## Overview

Vega SDK 2.0 removes the experimental IDL APIs that earlier SDKs shipped, and the deprecated APIs that have stable successors. Apps already built with an earlier SDK keep running, but building with Vega SDK 2.0 fails wherever code still uses them. The developer usually sees this as a missing package, header, namespace, or interface.

Every one of those failures is answered by one document: `vega_sdk_2_0_experimental_api_migration_guide.md`. It maps each removed API to its stable replacement and lists what changed and what to do. This skill makes you read that guide, find every affected API in the project (not only the one in the first error), and migrate them in the order the guide gives.

## Core Concepts

- The guide is the source of truth. Don't infer a replacement from a similar-looking name: several stable interfaces keep the experimental names but change their signatures, and messaging is a full redesign.
- A missing package is intentional if it is depicted in the guide. It was removed from the SDK, so the fix is to migrate, never to restore the old API.
- The per-API sections apply to native code: C++ sources and headers, and the IDL packages listed in `CMakeLists.txt` (`kepler_add_idl_import_library(... PACKAGES ...)`) or `conanfile.py`. A JavaScript/TypeScript-only app with no native module of its own only needs the guide's manifest section.
- Some sections depend on others. Messaging comes before the Lifecycle Management API and Tasks, and the Lifecycle Management API moves together with Lifecycle control. Follow the guide's Suggested order section.
- Some items are marked **Unresolved** in the guide (for example `onReconfigure`, constructing a `TextChunk2`, and `getShareableSurfaceRegistry()`). There is no documented replacement yet, so don't invent one.
- A passing build doesn't prove the app is clean. Deprecated APIs don't contain the word experimental, and an app built with an earlier SDK that queries `IGraphicsModule5` fails at runtime, not at build time. Scan the sources.

## Common Mistakes

| Problem | Fix |
|---|---|
| Loading the guide for a problem that isn't part of moving an app to Vega SDK 2.0 (the app already built with Vega SDK 2.0, it was created with Vega SDK 2.0, or the failure is unrelated to the move) | The guide doesn't apply. Troubleshoot it as a normal build failure (`amazon-devices-vega-build-and-run`) |
| Build can't find an IDL package, `apmf/iface/...` header, or namespace containing `experimental` (`experimental_mr33`, `experimental_vr10`, `experimental_control_2024_02`, `experimental.intl.input_method`, `Experimental_MR33`) | The API was removed in Vega SDK 2.0. Read `vega_sdk_2_0_experimental_api_migration_guide.md`, find the name in its "Which of these apply to you" table, and apply that section |
| Build can't find unversioned `IContentPersonalizationServer`, `ISubscriptionEntitlementServer`, `kepler_channel_server`, `IProgramLineupProvider`, or `TextChunk` | Deprecated interface removed from Vega SDK 2.0. Apply the matching guide section (Content Personalization, Subscription Entitlement, Channel server, EPG program lineup, UCC TextChunk) |
| Build can't find `IObjectFactory` or `createDisplayController` | Apply the guide's Graphics section. These aren't experimental, so a search for experimental misses them |
| `vega build` or `vega project doctor` reports `removed-idl-usage` or `deprecated-idl-usage` | Look up the reported interface in the guide and apply its section |
| An app built with an earlier SDK fails on a Vega 2.0 device with an IDL hash break exception | Apply the guide's UI toolkit graphics section, then rebuild and resubmit the app |
| Restoring the removed API: copying old IDL files into the project, adding the experimental package back to the import list, or pinning an older SDK to get the build green | Don't. Migrate to the stable API the guide names |
| Fixing only the API named in the first error | Search the whole project first (Workflow step 3). The build stops at the first failure and hides the rest |
| Using a guide section marked **Unresolved** as if it had a replacement | Stop and tell the developer which item is unresolved. The guide says to ask their Amazon contact before migrating it |

Use `amazon-devices-buildertools-mcp:search_documentation` to find troubleshooting guides and learn more about any topic.

## Workflow

1. **Confirm the developer is moving the app to Vega SDK 2.0.** Do this before loading the guide. This skill handles only two cases:
   - **Migrating to Vega SDK 2.0:** the developer wants to move an app that uses an earlier Vega SDK to Vega SDK 2.0. This includes an app built with an earlier SDK that fails only on a Vega 2.0 device, because the fix is to rebuild it with Vega SDK 2.0. `vega --version` must report an `Active SDK Version` of 2.0 or later. If it's older, have the developer install Vega SDK 2.0 first (see `amazon-devices-vega-setup-sdk`), then continue.
   - **First build with Vega SDK 2.0:** the app used an earlier SDK, and the developer is fixing the failures from building it with Vega SDK 2.0 for the first time. `vega --version` reports an `Active SDK Version` of 2.0 or later, and the app hasn't built successfully with Vega SDK 2.0 yet.

   Anything else is out of scope: an app that already built with Vega SDK 2.0 and then started failing, an app that was created with Vega SDK 2.0, or a failure unrelated to the move to Vega SDK 2.0. For those, don't load the guide. Stop and troubleshoot them as normal build or runtime problems (see `amazon-devices-vega-build-and-run`). If you can't tell which case applies, ask the developer whether the app was built with an earlier SDK and whether it has built with Vega SDK 2.0 before.
2. **Read the guide.** Use `amazon-devices-buildertools-mcp:read_document` to read `vega_sdk_2_0_experimental_api_migration_guide.md` before changing any code. If it isn't found by that name, use `amazon-devices-buildertools-mcp:list_documents` or `amazon-devices-buildertools-mcp:search_documentation` to locate it.
3. **Find every affected API.** Search the project's native sources and build files, case-insensitively, for every name in the "If you find" column of the guide's "Which of these apply to you" table. Native sources and build files are C and C++ sources and headers (`.cpp`, `.cc`, `.c`, `.h`, `.hpp`), `.idl` files, `CMakeLists.txt`, `.cmake` files, and `conanfile.py`. Skip `node_modules` and `build`. Map each match to the section the table names. Drop matches that already use a stable or `2` version (for example `IContentPersonalizationServer2`, `kepler_channel_server2`, `TextChunk2`, or `executionCompleted()` with no argument). If nothing matches, the app only needs the manifest change.
4. **Plan and confirm.** List the affected sections in the guide's Suggested order, with the guide's effort estimate and the files each one touches. Call out every **Unresolved** item. Present the plan and wait for the developer to confirm before editing code.
5. **Update the manifest.** Apply the guide's "Target Vega 2.0 in app Manifest" section.
6. **Migrate one section at a time.** For each section, change the IDL package names in `CMakeLists.txt` or `conanfile.py`, then the includes and namespaces, then the call sites, as the section describes. When you need an exact signature, read the stable IDL file the section names in the developer's installed Vega SDK. Migrate coupled sections together (Messaging with Tasks, the Lifecycle Management API with Lifecycle control). When you reach an Unresolved item, stop and ask the developer how to proceed rather than guessing a replacement, and explain that code still using a removed API won't build with Vega SDK 2.0.
7. **Verify.** Re-run the search from step 3 and confirm only stable or `2` versions remain. Build with Vega SDK 2.0 and show the developer the real build output, then run `vega project doctor` and confirm it reports no IDL findings. Test the paths the guide calls out (for messaging: send, receive, response, and filter). Never report success without the build result. List any Unresolved items left for the developer.

## Dependencies

Tools used from `amazon-devices-buildertools-mcp`:
- `amazon-devices-buildertools-mcp:read_document`
- `amazon-devices-buildertools-mcp:list_documents`
- `amazon-devices-buildertools-mcp:search_documentation`
