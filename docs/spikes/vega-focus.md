# Vega Focus: Model-Driven Focus on the Guide and Channels Screens

Written 2026-11-17. This records why two screens move focus with their own key handler instead of Vega's native
Cartesian focus (`TVFocusGuideView`, `FocusManager`), as `CLAUDE.md` asks for any departure from the platform API.

## What Vega provides

Vega's focus engine (Amazon's `react_native_for_vega_tv_app_focus_management.md`) moves focus to the nearest
*mounted* focusable view in the pressed direction. `TVFocusGuideView` adds remembered focus, redirects and traps, and
`FocusManager` moves focus by node handle. All three act on views that exist.

## Why the two screens do not use it

- **The guide and the Channels list mount a window, not the whole set.** The guide mounts `VISIBLE_ROWS` rows and only
  the cells inside the visible half hours (`app/src/guide/Guide.tsx`). The Channels list draws a few rows around the
  focus (`drawDistance`, #124). Focus must reach a row or cell that is not mounted yet, and Cartesian search cannot
  find a view that does not exist.
- **The moves are ported rules, not distances.** The guide's moves (`guideNav.ts`) port the reference's
  `GuideFocus.kt`: Up and Down skip empty rows, wrap, and land by the time anchor, never earlier than now. The Channels
  screen's moves (`channelsModel.ts`) port the sister Roku port's view model. As pure functions they are covered by unit
  tests. Native focus picks by on-screen distance and could land somewhere else.
- **One key handler, one focused item.** Each screen takes the remote's keys through `useTVEventHandler`, draws no
  focusable views and keeps `accessible={false}` on its root, so the native engine and the model never both own the
  focus. (The live screen also takes keys through `useTVEventHandler`, but it has no focusable items to move between.)

## What still follows the platform

- The sign-in screen and the lineup screen (`app/src/App.tsx`) are short lists of `Pressable`s, so they use native
  focus and `hasTVPreferredFocus`.
- Every focused item shows a ring (a border), not only a colour change, as Amazon's accessibility guidance requires.
  The ring is drawn transparent when the item is unfocused, so moving the focus never shifts the layout.

## When to revisit

If a screen stops windowing (it mounts every item), or Vega adds focus on items that are not mounted, native focus
with `TVFocusGuideView` becomes possible and should be preferred.
