---
name: "amazon-devices-fos-native-accessibility"
description: |
  Answer accessibility questions and write accessible code for native Fire OS (Java/Kotlin, Views or Compose for TV) Fire TV apps using the A11Y Compass knowledge base, which is device-verified against VoiceView, Screen Magnifier and Text Banner on Fire TV.
  Use when a developer working on a Fire OS or Android TV app adds or changes a UI control (a button, icon button, toggle, switch, slider, list, card, dialog or custom view) and wants it accessible or working with VoiceView, or asks about accessibility, VoiceView, TalkBack-style screen reader behaviour, Text Banner, contentDescription, labelFor or labeledBy, importantForAccessibility, roles or className, checked/selected/expanded state, stateDescription, usage hints, headings or screen titles, live regions, announceForAccessibility, sliders or SeekBar, custom views, AccessibilityDelegate or AccessibilityNodeInfo, long press or accessibility actions, or asks to make, audit or fix a screen or component so it is accessible. Not for React Native for Vega apps.
  
version: "1.0.0"
tags: ["fos", "fos_native", "fire-os", "android", "accessibility", "a11y", "voiceview", "text-banner", "compose"]
---

# Fire OS Native Accessibility (A11Y Compass)

## Prerequisites

This skill requires the `amazon-devices-buildertools-mcp` MCP server. Install the MCP server in your AI agent's MCP configuration. Example:

    {
      "amazon-devices-buildertools-mcp": {
        "command": "npx",
        "args": ["-y", "@amazon-devices/amazon-devices-buildertools-mcp@latest"]
      }
    }

If your agent loads MCP tools on demand, load `read_document` from `amazon-devices-buildertools-mcp` before you answer.

## Overview

Fire TV is driven by a remote, not touch, and VoiceView on Fire TV behaves differently from TalkBack on a phone in ways that change the right answer. General Android accessibility guidance is often wrong here. A11Y Compass is the authoritative source for Fire OS native apps: its documents were verified on Fire TV devices, and each one defines what correct behaviour is and what counts as broken.

**Do not answer a Fire OS accessibility question from general Android knowledge, and do not answer from the app's code alone.** Read the matching A11Y Compass document first, even when the question looks familiar.

## Core Concepts

These are the cases where general Android answers go wrong on Fire TV. Each is covered in full in the document named.

- **Custom accessibility actions are not a route on Fire TV.** VoiceView there does not announce, hint at or let the customer browse them, so an interaction exposed only as a custom action (for example a long-press menu) is unreachable. Give it a focusable control instead. See `fos_native_a11y_custom_components.md`.
- **Swapping a fragment is not a new window.** Replacing content inside the same Activity gets no automatic screen-change announcement. Give the screen a visible title marked as a heading and land focus on content that identifies it. See `fos_native_a11y_context_presenting.md`.
- **State changes are spoken only for the focused element.** A change elsewhere on screen is a dynamic content update, not a state change. See `fos_native_a11y_component_state.md` and `fos_native_a11y_dynamic_content_updates.md`.
- **`stateDescription` replaces the spoken state.** A `Switch` with `textOn`/`textOff` reports those words as its state. Set the state flags as well, so the state stays machine-readable. See `fos_native_a11y_component_state.md`.
- **Prefer a label association over the `describedBy` extra.** The `com.amazon.accessibility.describedBy` extra is a last resort, and a control with only a description has no name. See `fos_native_a11y_labels_descriptions.md`.
- **A standard `SeekBar` works out of the box.** The remote adjusts it with the D-pad. Custom sliders must handle the D-pad and report the new value. See `fos_native_a11y_dynamic_content_updates.md`.

## Workflow

1. Pick the document or documents for the question:

| Developer is asking about... | `document_uri` to read |
|---|---|
| Names, `contentDescription`, `labelFor`, `labeledBy`, icon buttons, decorative images, grouping, `importantForAccessibility` | `fos_native_a11y_labels_descriptions.md` |
| Component type, `className`, announced as "button" / "checkbox" / "slider", Compose `Role` | `fos_native_a11y_component_role.md` |
| Checked, selected, enabled, expanded, `stateDescription`, toggle state not announced | `fos_native_a11y_component_state.md` |
| Usage hints, `usageHint.remote`, tooltip text, navigation instructions | `fos_native_a11y_usage_hints.md` |
| Screen entry, screen or section titles, headings, container labels, orientation text, collections | `fos_native_a11y_context_presenting.md` |
| Content that changes, live regions, `announceForAccessibility`, progress, sliders, range values | `fos_native_a11y_dynamic_content_updates.md` |
| A custom `View` or Composable, custom toggle or slider, composite cards, accessibility actions, long press, `AccessibilityDelegateCompat` | `fos_native_a11y_custom_components.md` |

   A component built from scratch usually needs `fos_native_a11y_custom_components.md` **plus** the document for the property being asked about.

2. Call `amazon-devices-buildertools-mcp:read_document` with that `document_uri`, for example `read_document(document_uri: "fos_native_a11y_labels_descriptions.md")`.
3. Answer, or write the code, using only what the documents say. Check the app's existing code against the document's **Broken** definitions and **Don'ts**.
4. For routing details and the full response rules, read `a11y_compass_fos_native_get_started.md`.
5. End the answer with: 📚 *Source: A11Y Compass Knowledge Base*

Captions, subtitles and audio description are not covered for Fire OS native apps yet. Say so, and do not use the Vega caption or audio-description documents, which describe a different API.

## Dependencies

Tools used from `amazon-devices-buildertools-mcp`:
- `amazon-devices-buildertools-mcp:read_document`
- `amazon-devices-buildertools-mcp:list_documents`
