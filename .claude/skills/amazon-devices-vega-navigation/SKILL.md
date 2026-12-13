---
name: "amazon-devices-vega-navigation"
description: |
  Stack, tab, and drawer navigation using Amazon-specific react-navigation packages.
  Use when a developer needs to implement screen navigation in a Vega app.
  
version: "1.1.0"
tags: ["vega", "navigation", "routing", "stack", "tab"]
---

# Navigation

## Prerequisites

This skill requires the `amazon-devices-buildertools-mcp` MCP server. Install the MCP server in your AI agent's MCP configuration. Example:

    {
      "amazon-devices-buildertools-mcp": {
        "command": "npx",
        "args": ["-y", "@amazon-devices/amazon-devices-buildertools-mcp@latest"]
      }
    }

## Overview

Vega uses Amazon-specific navigation packages — not the standard `@react-navigation/` packages from npm. The packages provide TV-optimized focus management and screen transitions.

## Core Concepts

- Use `@amazon-devices/react-navigation__native` and `@amazon-devices/react-navigation__stack` — NOT `@react-navigation/native` or `@react-navigation/stack`
- Package names use double underscores: `react-navigation__native` (not single underscore or slash)
- Versions depend on the app's React Native line and are NEVER hard-coded in this skill. The Package Version Matrix in `react_native_for_vega_version_specific_knowledge_base.md` is the source of truth. A package from the wrong line crashes the app at launch (native SIGABRT) even though the build passes.
- Call `enableScreens()` and `enableFreeze()` from `@amazon-devices/react-native-screens` at app entry point for performance
- `NavigationContainer` comes from `@amazon-devices/react-navigation__native`
- Use `createStackNavigator` from `@amazon-devices/react-navigation__stack` — this is the JS-based stack navigator and works with the minimal dependency set

Required packages:

Replace `<version from Package Version Matrix>` with the value from the package's row in the Package Version Matrix in `react_native_for_vega_version_specific_knowledge_base.md`.

```json
"dependencies": {
    "@amazon-devices/react-navigation__stack": "<version from Package Version Matrix>",
    "@amazon-devices/react-navigation__native": "<version from Package Version Matrix>",
    "@amazon-devices/react-native-screens": "<version from Package Version Matrix>"
}
```

Correct imports:

```typescript
import {enableFreeze, enableScreens} from '@amazon-devices/react-native-screens';
import {createStackNavigator} from '@amazon-devices/react-navigation__stack';
import {NavigationContainer} from '@amazon-devices/react-navigation__native';
```

## Common Mistakes

| Problem | Fix |
|---|---|
| Using `@react-navigation/` packages | Replace with `@amazon-devices/react-navigation__` packages — standard React Navigation packages don't work on Vega |
| App builds, then aborts at launch (SIGABRT) after navigation was added | Navigation packages are from the wrong React Native line. Read `react-native` in `package.json`, take the versions for that line from the Package Version Matrix in `react_native_for_vega_version_specific_knowledge_base.md`, reinstall, rebuild |
| Using `createNativeStackNavigator` without extra deps | Use `createStackNavigator` from `@amazon-devices/react-navigation__stack` instead — it works with the minimal 3-package dependency set. Native stack requires additional packages (`native-stack`, `safe-area-context`). |
| Single underscore in package name | Use double underscores: `react-navigation__native` not `react-navigation_native` |
| Missing `enableScreens()` call | Add `enableScreens()` and `enableFreeze()` at app entry point for performance |
| Navigation not responding to D-Pad | Ensure `@amazon-devices/react-native-screens` is installed — it provides TV-optimized screen management |

Use `amazon-devices-buildertools-mcp:search_documentation` to find troubleshooting guides and learn more about any topic.

## Workflow

1. Detect the React Native line: read `react-native` (and `@amazon-devices/react-native-kepler`) in the app's `package.json`. Use the matching column of the Package Version Matrix.
2. Use `amazon-devices-buildertools-mcp:read_document` to read `react_native_for_vega_version_specific_knowledge_base.md` and take the navigation, screens and safe-area-context versions for that line from its Package Version Matrix. Do NOT write versions from memory.
3. Use `amazon-devices-buildertools-mcp:read_document` to read `react_native_for_vega_navigation.md` for the complete navigation guide
4. Use `amazon-devices-buildertools-mcp:list_documents` to discover related docs (focus management, deep linking)
5. Use `amazon-devices-buildertools-mcp:search_documentation` to find specific navigation topics

## Dependencies

Tools used from `amazon-devices-buildertools-mcp`:
- `amazon-devices-buildertools-mcp:read_document`
- `amazon-devices-buildertools-mcp:list_documents`
- `amazon-devices-buildertools-mcp:search_documentation`
