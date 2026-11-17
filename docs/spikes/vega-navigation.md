# Vega Navigation: Why the App Does Not Use React Navigation

Written 2026-11-17. This records why `app/src/App.tsx` switches screens with one `useState` instead of Amazon's
navigation packages (`@amazon-devices/react-navigation__native`, `@amazon-devices/react-navigation__stack`,
`@amazon-devices/react-native-screens`), as `CLAUDE.md` asks for any departure from the platform library. It is a
documented non-fit (the second case of that rule), not a measured gap. An architecture review on 2026-11-17 recommended keeping the switch.

## The screens and how they change

`App.tsx` holds one `Screen` value. There is no history: every change replaces the screen.

| From | Event | To |
|------|-------|----|
| sign-in | sign in, Quick Connect, or the synthetic library | loading |
| loading | the lineup is built | live (the `channels` screen, view `live`) |
| loading | the load fails | failed |
| failed | Back to sign-in | sign-in |
| live | Back | the guide opens over the picture (inside the live screen) |
| live (guide menu) | Channels | Channels (view `manage`); the live screen unmounts and its player is released |
| live (guide menu) | Sign out | sign-in |
| live (guide menu) | Exit, or Back at the end of the guide's Back ladder | the app exits |
| live (debug builds) | results | the debug results screen |
| Channels | done (Back, or a change saved) | a new live screen with the replanned lineup and the chosen channel |
| any | the session is cleared or expires | sign-in |

The guide is part of the live screen, not a screen of its own: it shares the live screen's player, transport-key
ownership and sign-out sequence (`app/src/live/LiveScreen.tsx`). Its Back ladder (`app/src/guide/guideNav.ts`, ported
from the reference) moves focus inside the guide. The screens' own Back handling uses React Native's `BackHandler`.

## Why not a stack navigator

- **Nothing to stack.** No screen returns to the one under it. Channels can replan the lineup, so the live screen must be
  built again after it; a stack would need `replace` or `reset` everywhere, which is today's switch with more code.
- **A hidden live screen keeps working.** In a stack the live screen stays mounted under Channels. `enableFreeze()`
  stops it rendering, but its effects stay live: the remote's key handler (Up and Down retune), the media-control target
  (voice and transport commands), its timers and the player's callbacks. The picture would also keep playing, and the
  server would keep transcoding. Each of those would need a new focus gate in the code with the most device history
  (#124, #134).
- **The guide cannot be a modal route.** It would need the live screen's player callbacks as route params (React
  Navigation warns against non-serialisable params) or a new shared context, and it would put a native screens container
  over the video surface, which has never been checked on a stick. The overlay used now works on the device.
- **Cost without a change for the viewer.** Three packages whose versions must match the React Native line (a wrong one
  aborts at launch, and CI does not run `build-vega`), a rewrite of `App.tsx` and the live screen, new Jest mocks, and
  another stick run for #124, #131 and #134. The viewer would see nothing different.

## When to revisit

- A real back stack appears: a settings screen with sub-pages, or a programme page with history.
- Deep links or Content Launcher entry points need routes (for example Matter Casting work).
- More than about two full screens besides live TV.
