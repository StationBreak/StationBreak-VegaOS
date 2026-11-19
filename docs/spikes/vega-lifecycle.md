# Vega Lifecycle: What the App Is Told When It Leaves the Screen

**Open question. Nothing here has been measured.** No stick or virtual-device run has been made for it. Fill the table
in from a run on a Fire TV Stick, with the debug `trace` lines, and then remove this paragraph.

## Why it matters

Amazon's media-app requirement ("General requirements for media apps") is that playback resources are released when the
Lifecycle Manager pushes the app to the background, and its pre-submission tests (Home, another app, TV off, HDMI
unplugged, screensaver, Alexa) all check that nothing plays or leaks audio afterwards. The live screen
(`app/src/live/LiveScreen.tsx`) releases through `BackgroundGate`, which is fed by React Native's `AppState` `"change"`
event (`app/src/live/watchBackground.ts`): `"background"` releases, `"active"` tunes again.

That works only if the platform sends `"background"` for each of those cases. Amazon's app-state page says Home and
another app launched send `"background"`, a Voice Search overlay sends `blur` and not `"background"`, and HDMI
disconnect is a separate `displayChange` event on the Kepler app-state manager. It does not say what TV off, an HDMI
input switch or the screensaver send.

## To measure

Per trigger, on a stick: which `AppState` values arrive and in what order; whether `blur`, `focus`, the Kepler
`reconfigure` (`homePressed`) or `displayChange` events arrive instead or as well; whether the app is suspended with no
JavaScript event at all; and whether audio or picture is still playing afterwards.

| Trigger                                | `AppState` "change" values seen | Other events | Released (no audio after) | Resumes on return |
| -------------------------------------- | ------------------------------- | ------------ | ------------------------- | ----------------- |
| Home button                            | not measured                    | not measured | not measured              | not measured      |
| Another app launched                   | not measured                    | not measured | not measured              | not measured      |
| TV power off, then on                  | not measured                    | not measured | not measured              | not measured      |
| HDMI input switched away and back      | not measured                    | not measured | not measured              | not measured      |
| HDMI unplugged 5 min, replugged        | not measured                    | not measured | not measured              | not measured      |
| Screensaver, then Back                 | not measured                    | not measured | not measured              | not measured      |
| Alexa voice search                     | not measured                    | not measured | not measured              | not measured      |
| Bluetooth audio connected mid-playback | not measured                    | not measured | not measured              | not measured      |

If a trigger sends no `"background"`, the gate does not release for it, and the fix is the Kepler event for that
trigger (`reconfigure`, `displayChange`, `blur`) fed to the same `BackgroundGate`, not a second teardown.

## Method

`debugTrace.ts` logs in debug builds. A temporary `AppState` and Kepler app-state listener that logs each event name and
value, with no URL, token or title, is enough. Debug builds on Vega abort after about eight minutes without a React
DevTools listener on port 8097, and the debug JS console stalls in roughly four-minute windows, so judge by screenshots
and by audio, not by missing log lines.
