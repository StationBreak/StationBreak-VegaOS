# Inventory: every way playback can start in this app (for the Kids Mode lock, MUST 6)

Docs only. The PIN storage note (`kids-lock-pin-storage.md`, section 8, MUST 6) requires that the lock's unknown and
`Unavailable` states **deny at every playback entry point**, enforced where playback is resolved or a channel is tuned, not
only where lists are built. This is the list of those points in the code as it stands (`app/`, read at this commit), with
where each ends up and where the one rule should sit. It is a list, not a design of the UI. Tracked in #94.

## 1. What the app declares to the platform (`app/manifest.toml`)

- One component, `tv.stationbreak.app.main` (interactive, singleton, the React Native runtime). **No** second component, no
  service, no headless task, no content launcher, no channel or EPG provider, no deep-link or intent filter, no voice or
  Matter capability. Nothing outside the app's own screen can ask it to play a title or tune a channel.
- The media category and the `IMediaPlaybackServer` interface (commands `SkipForward`, `SkipBackward`, feature
  `VariableSpeed`): the platform's media controls and remote transport keys reach the app (`liveMediaControls.ts`). They act on
  **what is already playing** (play, pause, step back, step ahead); they never choose content.
- No other JS runtime: `index.js` registers one component (`AppRegistry.registerComponent`); there is no
  `registerHeadlessTask`. So there is one lock state in one runtime today. If a headless or Live TV component is ever added,
  the lock must read the stored record itself (MUST 6, entry point 5 of the note).

If the manifest gains any of these, this document changes in the same PR and the new entry point gets its test.

## 2. Screens that lead to playback (`app/src/App.tsx`)

`SignInScreen` -> loading -> `ChannelsRoute` (`view: "manage"`, "Watch" with a start channel) -> `LiveRoute`
(`view: "live"`, `startChannel`). The debug results screen (`onDebugResults`, debug builds) does not play. Nothing but
`LiveScreen` plays.

## 3. The entry points in `LiveScreen` (`app/src/live/LiveScreen.tsx`)

Everything below ends in **`playAir` -> `startAt`** (tune a block) or **`startAt`** alone (re-describe the same item), which
call `source.describe(item, offsetMs)` and then `controller.start(target)`.

| # | Entry point | How it gets there |
| --- | --- | --- |
| 1 | First tune when the screen opens | `openChannel` -> `tune` (the wanted `startChannel` when on air, else the first on-air channel) |
| 2 | Guide select | `onGuideTune(number)` -> `tune` |
| 3 | Channel flip (Up/Down, channel keys) | `FlipSettler` settles -> `tune(number)` (after a number animation) |
| 4 | A block ends on its own | the block timer -> `playAirRef.current(next, true)` (the next block of the same channel) |
| 5 | Back from the background | `BackgroundGate.retune` -> `retuneRef` -> `tune(channel)` or `openChannel` |
| 6 | Audio focus granted after a pause | `AudioFocusPolicy.retune` -> `dropTune()` then `retuneRef` |
| 7 | Go live / catch up after being behind | `applyTransport` `goLive` -> `PlayerController.seek` in the playing player (same block, `airAllowed` asked), else `playAirRef.current(air, true)`; `catchUp` -> the latter |
| 8 | A seek (step keys, media controls) | `applyTransport` `seek` -> `PlayerController.seek` in the playing player, else `startAt(air, toMs, token)` |
| 9 | A track, subtitle or version choice | `chooseTrack` -> `applyTransport([{ kind: "seek", ... }])` -> `startAt` |
| 10 | Retry after an error | the error card then a tune of the same channel (`airing.current = null`, then a flip, a guide select or a retune) |
| 11 | Resume after a pause | `controller.resume()` continues the **current** player; it starts no new content |
| 12 | Remote and media-control transport keys | `liveKeys.ts`, `liveMediaControls.ts`: play, pause, step; they act on the current block only |

Entry points 1 to 10 each choose a **channel number** (or keep the current one) and an item; 11 and 12 do not.

## 4. Where the rule should sit

Two choke points cover every row above, and the rule belongs in **both**, because each guards a different failure:

1. **`tune(number)` / `playAir(air)`** (the screen): the number is known here. `kidsLockAllows(state, number, floor)` is checked
   before anything is started (the floor is `ChannelFloors.of` for the channel the number maps to, a number that maps to no
   channel is denied, and an `offAir` state allows nothing); a denied channel is not tuned and shows the card the Fire shows (the UI spec's concern). This
   covers rows 1 to 7 and 10. `startAt` of the *current* channel (rows 8 and 9) is the same channel the viewer is already on,
   so it needs the check only for a lock that **came on while playing** (see below).
2. **`source.describe(item, offset)`** (the playback source, `serverPlayback.ts` and `syntheticPlayback.ts` through
   `PlaybackSource`): the last place before a stream is asked for. A wrapper that takes the lock's state and the channel
   number the describe is for and refuses (`{ kind: "none", reason: ... }`) for a channel the lock does not allow, or while
   the state is unknown or `Unavailable`. This covers every row, including the ones that skip `tune` (8, 9). It is the Fire's
   `KidsLockedScheduleSource` idea (the Fire wraps the schedule source and the channel repository the same way).

Also required (the lock changes while the screen is open): **when the lock turns on**, or its cap goes down, the channel on
air is re-checked at once: a channel the new state does not allow is stopped and the screen tunes the first allowed one. The
state is a stream (the unknown state first), so the screen subscribes; it never reads a stored value once and keeps it.

`kidsLockAllows` stays the only place that decides visibility (note 4a.6): the wrapper and `tune` both call it and nothing
else.

## 5. What is not an entry point (and why)

- **Lists** (the guide, the Channels screen, the picker rows): they must hide channels the lock does not allow, but hiding
  is not enforcement; entry points 1 to 10 enforce.
- **The track chooser** (`trackChooser`): it re-describes the *current* item (row 9); it names no other channel.
- **The reporter** (`LiveReporting`): it reports what plays; it starts nothing.
- **Synthetic playback** (`syntheticPlayback.ts`, debug builds and the Vega Virtual Device): it is a `PlaybackSource` like the
  server's, so choke point 2 covers it; it is not shipped in a release.

## 6. Tests the lock code carries (one per row, and per state)

For each row 1 to 10 in section 3, and for each of: the lock **off**, **on** with an allowed number, **on** with a denied
number, **unknown** (not yet read) and **Unavailable**: a test that the stream is (or is not) requested. Plus: a lock turned
on while a denied channel plays stops it; a headless or second runtime does not exist (a test on `manifest.toml` that no
service, headless task, intent filter or content-launcher entry appears without this document changing). Rows 11 and 12 have
one test that they start nothing.

## 7. Open checks (device, after the owner's go)

- That the platform really adds nothing to launch: no launcher tile deep link, no "continue watching" row, no Live TV
  integration, no voice entry for an app that declares none (the manifest declares none; the device can still list the app in
  the OS's own surfaces).
- That Vega's media controls (the remote's transport keys while the app is in the background) cannot start a stream: the
  background gate releases the player, and a transport command with nothing playing must do nothing.
