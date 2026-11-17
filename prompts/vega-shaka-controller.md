Edit ONLY these files: app/src/live/player/playerController.ts, app/src/live/player/w3cPlatform.ts,
app/src/live/player/playerController.test.ts, app/src/live/player/playerController.surface.test.ts and
app/src/live/player/playerController.transport.test.ts. Do not edit or create any other file. Style: keep each file's
style (TypeScript strict, no `any`, 2 spaces, double quotes, trailing commas, plain-English comments).

Why (issues #124, #127): playback moves from the app's own HLS feeder (`runFeeder` and a media source the controller
fed) to Shaka Player, the player Amazon documents for HLS on Vega. The engine is done and tested:
app/src/live/player/streamEngine.ts (the interface) and app/src/live/player/shakaEngine.ts (`createShakaEngine`). This
step makes the controller hand each tune to an engine. The feeder files are deleted afterwards by hand; after this
step nothing in these five files may import from "./hlsFeeder" except the TYPE `FeederFetch` where a test needs it.

## playerController.ts

Keep: the class name and constructor, `start`, `stop`, `attachSurface`, `detachSurface`, `pause`, `resume`,
`positionMs`, `giveSurface`, `removeTuneListeners`, the job chain (starts and stops run one after another), the
generation/`stale()` checks, the watchdog, `onPlayer`, `onPlaying`, `focusControls`, `attachDelayMs`,
`releaseSettleMs`, the `errorClass` helper, and these trace calls EXACTLY as they are now (same arguments):
`trace("play:create")`, `trace("play:initfailed", errorClass(e))`, `trace("play:initialized")`, `trace("play:waiting")`,
`trace("play:ended")`, the "play:timeupdate" trace, the "play:stalled" and "play:buffered" watchdog traces,
`trace("play:playing")`, `trace("play:playthrew", errorClass(e))`, the `trace("play:seekedto", undefined, atMs)` and
the "play:bufferend" trace.

Remove entirely: `SourceBufferLike`, `MediaSourceLike`, `PlayerLike.src`, `PlayerPlatform.createMediaSource`,
`createObjectUrl`, `revokeObjectUrl`, the `reusePlayer` option and `retire()`, the `objectUrl` and `mediaSource`
fields, the `sink`, `runFeeder`, `FeederError`, `SourceBufferChoice`, `carriesAudio`/`audioRefused`, and the traces
"play:sourceopen", "play:buffer", "play:bufferrefused", "play:append", "play:appendthrew", "play:firstsegment",
"play:feedfailed". `PlayerErrorKind` becomes `"stream" | "player"` (the engine cannot tell sound from picture).

Add to `PlayerPlatform<P>`:
```ts
  /** Makes the engine that plays one tune on `player` (Shaka on Vega). Called after the player is initialised. */
  createEngine(player: P, source: EngineSource): StreamEngine;
```
(`import type { EngineSource, StreamEngine } from "./streamEngine";`). Add a private field
`private engine: StreamEngine | null = null;`.

`start(target)`: always `release()` then `play(run, target)` in the job chain (no reuse).

`release()`, in this order (Amazon's documented teardown order: listeners, surface, pause, player engine, deinit):
take `current` (return if null) and set it null; take `engine` and set it null; clear the watchdog; remove the tune
listeners; `onPlayer(null)`; clear the surface handle if attached (as now); `initialised = false`; `placed = false`;
`pause()` in try/catch; `if (engine !== null) await engine.destroy()` in try/catch; `await player.deinitialize()` in
try/catch; then the settle sleep as now.

`play(run, target)`: as now up to and including the attach sleep (create, initialize, surface, focusControls,
onPlayer, sleep), then the per-tune listeners as now ("error", "waiting", "ended", "timeupdate", "playing", all
recorded in `tuneListeners`), except the "error" listener becomes:
```ts
    const onPlayerError = (): void => {
      const code = (player as { error?: { code?: unknown } | null }).error?.code;
      trace("play:error", undefined, typeof code === "number" ? code : undefined);
      if (!stale()) this.deps.onError("player");
    };
```
Then:
```ts
    const engine = platform.createEngine(player, {
      playlistUrl: target.playlistUrl,
      headers: target.headers,
      fetch: target.fetch,
    });
    if (stale() || this.current !== player) {
      await engine.destroy();
      return;
    }
    this.engine = engine;
    engine.onError((failure) => {
      trace("play:enginefailed", failure.kind, failure.code ?? undefined);
      if (!stale()) this.deps.onError(failure.kind);
    });
    trace("play:load", undefined, Math.round(target.startOffsetMs));
    const failure = await engine.load(target.startOffsetMs / 1000);
    if (stale()) return;
    if (failure !== null) {
      trace("play:loadfailed", failure.kind, failure.code ?? undefined);
      this.deps.onError(failure.kind);
      return;
    }
```
then mark placed and play: `this.placed = true;`, the existing "play:seekedto" and "play:bufferend" traces (now
after the load: `const atMs = Math.round(player.currentTime * 1000);`), then `player.play()` in try/catch with the
existing "play:playthrew" handling. The engine seeks for the app (Shaka's load takes the start time), so the
controller no longer sets `currentTime`.

Update the file's header comment: one player at a time, each tune played by an engine the platform makes (Shaka on
Vega), released in Amazon's order. Keep "Nothing here logs, and no error it reports carries a URL or platform text."

## w3cPlatform.ts

Remove `createMediaSource`, `createObjectUrl`, `revokeObjectUrl` and the `MediaSourceLike` import. Keep
`W3CLibPolyfill.install()` in `createPlayer` (Shaka attaches through `URL.createObjectURL(mediaSource)`, which this
polyfill provides; say so in the comment). Add
`createEngine: (player, source) => createShakaEngine(player, source),` with
`import { createShakaEngine } from "./shakaEngine";`.

## The three test files

Replace every use of FakeMediaSource, object URLs, playlists, segments, `src`, `sourceBufferType`, the feeder and
the fetch fake with a `FakeEngine` made by the fake platform's `createEngine`:
```ts
class FakeEngine implements StreamEngine {
  // records "e<n>.load <seconds>" and "e<n>.destroy" into the shared log;
  // load() resolves a per-test result (null, or a failure), optionally gated by a promise the test controls;
  // onError listeners can be fired by the test (fail(failure)); destroy() resolves.
}
```
The fake platform records `createEngine` in the log as `p<n>.engine` and keeps the engines in an array. A target is
`{ kind: "hlsMse", playlistUrl: "http://test.invalid/s/media.m3u8", headers: {}, fetch: <a fetch that throws if
called>, sourceBufferType: "video/mp4", startOffsetMs: <n> }` (the controller must never call fetch itself).

playerController.test.ts must cover, each as its own `it`:
- start: initialize, then createEngine, then load with startOffsetMs / 1000, then play, in that order; `onPlaying`
  only when the player emits "playing".
- position: `positionMs()` is null until load resolves, then the player's currentTime in whole ms.
- a load failure `{ kind: "stream", code: 1001 }` is reported once as "stream", play is not called; a "player"
  failure as "player".
- an engine error after load (fail({ kind: "stream", code: 1002 })) is reported as "stream"; after stop, nothing.
- a player "error" event is reported once as "player"; a failed initialize is a "player" error and no engine is made.
- stop: in order, listeners removed, onPlayer(null), pause, engine destroy, deinitialize; a stop while load is still
  pending: the engine is destroyed, and when the gated load then resolves (even with a failure) nothing is reported
  and play is not called.
- a second start releases the first player (its engine destroyed, then deinitialize) before the second player is
  created; only the second engine loads.
- a stop during initialize: the half-made player is released, no engine is ever made for it.
- a deinitialize that rejects and a second stop do not throw.

playerController.surface.test.ts: keep the five surface tests and "works with a player that has no surface methods",
using FakeEngine; delete the "object URLs" describe; rewrite the hand-over test as: on a second start, the first
player's surface is cleared, its engine destroyed, then deinitialize, then the settle sleep, then the second player is
created (check the order in the log).

playerController.transport.test.ts: keep the three tests, using FakeEngine (position null before load resolves).

Run nothing; just write the files.
