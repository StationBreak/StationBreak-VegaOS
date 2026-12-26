# Vega Lifecycle: What the App Is Told When It Leaves the Screen

**Partly measured.** The rows below marked with a build come from one device batch on a Fire TV Stick (comments on #164: main at
`bbce724`, a debug build with a temporary event logger, since removed; the owner approved the live server and each Quick Connect).
Observations only, with the process outcome as the logs showed it. Rows marked "not measured" were not run. Remove this paragraph when the
table is complete.

## Why it matters

Amazon's media-app requirement ("General requirements for media apps") is that playback resources are released when the
Lifecycle Manager pushes the app to the background, and its pre-submission tests (Home, another app, TV off, HDMI
unplugged, screensaver, Alexa) all check that nothing plays or leaks audio afterwards. The live screen
(`app/src/live/LiveScreen.tsx`) releases through `BackgroundGate`, which is fed by the `"change"` event of Vega's own app-state
manager (`useKeplerAppStateManager()`, `app/src/live/watchBackground.ts`): `"background"` releases, `"active"` tunes again.
React Native's `AppState` is deprecated on Vega (https://developer.amazon.com/docs/react-native-vega/0.83/keplerappstate) and is not used.

That works only if the platform sends `"background"` for each of those cases. Amazon's app-state page says Home and
another app launched send `"background"`, a Voice Search overlay sends `blur` and not `"background"`, and HDMI
disconnect is a separate `displayChange` event on the Kepler app-state manager. It does not say what TV off, an HDMI
input switch or the screensaver send.

## Measured (main `bbce724`, debug build, Fire TV Stick) and not yet measured

The columns are what the stick showed. "App state seen" is the manager's `change` value (and, in the first row, that the
react-native listener saw the same).

| Trigger                                | App state seen                 | Other events                                       | Released (no audio after)                                                                                                      | On return                                                           |
| -------------------------------------- | ------------------------------ | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------- |
| Home button (playing)                  | `background` on both listeners | no blur, focus or reconfigure                      | yes: the player trace stopped, no audio on the launcher                                                                        | relaunch started at sign-in (the session was memory only then, #60) |
| Another app launched                   | not measured                   | not measured                                       | not measured                                                                                                                   | not measured                                                        |
| TV power off, then on                  | none                           | a platform media-control pause                     | yes: the OS ended the process about 3 s after the pause                                                                        | the app had to be relaunched (and, my reading, signed in again, as the session was memory only then, #60: interpretation, not a logged observation)      |
| HDMI input switched away and back      | none (about 2 min, not 5)      | a platform media-control pause                     | yes: playback stopped, no audio; the process survived                                                                          | picture paused; one play/pause key resumed it (the batch's reading: one media-control event, not two; interpretation)  |
| HDMI unplugged, replugged              | none (about 2 min, not 5)      | `displayChange` = `displayDisconnected` reached JS | the OS killed the app at the same moment (the stick log shows the display registry killing processes, ours and the launcher's) | the app was not running; relaunch and, my reading, sign-in (the session was memory only then, #60)          |
| Screensaver, then Back                 | not measured                   | not measured                                       | not measured                                                                                                                   | not measured                                                        |
| Alexa voice search (playing)           | none                           | `blur`, then `focus` about 7 s later               | paused, answered, resumed; no sound leaked (pass)                                                                              | resumed                                                             |
| Bluetooth audio connected mid-playback | not measured (no headset)      | not measured                                       | not measured                                                                                                                   | not measured                                                        |

**Not shown yet (a stick run is pending):** a full background-to-foreground cycle on the SAME process. The Home row above records one
`background`; the app was then relaunched, so the process restarted and never came back from the background. The gate depends on the second
event (`active`), and the manager has not been shown to deliver `background`, `active`, `background` across two trips (an upstream report
says it can stay bound to a dead root tag after the first cycle). The run: Home, relaunch from the launcher WITHOUT killing the process,
Home again; the Kepler listener should see `background`, `active`, `background`, and the channel should be retuned once on the return. Add the
row here after the run. Meanwhile the gate re-reads `getCurrentState()` on the `focus` event and on every resubscribe (it is idempotent), so a
missed `active` is recovered at focus.

What this means for the app: the gate's measured input is Home (and, per Amazon's page, another app launched). TV off and an HDMI
unplug end the process, so there is nothing for the app to release and the check that matters is the relaunch (the session is kept now,
#60). An input switch only pauses through the platform's media controls, which `liveMediaControls.ts` already routes. The Voice Search
overlay sends `blur` and `focus`, not `background`, and needs nothing from the gate.

If a trigger sends no `"background"`, the gate does not release for it, and the fix would be the manager's event for that
trigger (`reconfigure`, `displayChange`, `blur`) fed to the same `BackgroundGate`, not a second teardown. On the stick the
triggers that sent no `background` either ended the process (TV off, HDMI unplug) or only paused it (input switch, Alexa), so none
needs it today.

## Method

`debugTrace.ts` logs in debug builds. A temporary `AppState` and Kepler app-state listener that logs each event name and
value, with no URL, token or title, is enough. Debug builds on Vega abort after about eight minutes without a React
DevTools listener on port 8097, and the debug JS console stalls in roughly four-minute windows, so judge by screenshots
and by audio, not by missing log lines.
