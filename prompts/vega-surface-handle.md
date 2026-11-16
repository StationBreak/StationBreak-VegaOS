Edit ONLY app/src/live/player/playerController.ts and add tests in a NEW file
app/src/live/player/playerController.surface.test.ts. Do not edit any other file. Keep the file's style (TypeScript strict,
no `any`, 2 spaces, double quotes, trailing commas, plain-English comments). Never log anything new.

Why (issue #124): every tune makes a new VideoPlayer; the video surface handle is never set or cleared explicitly, and the
stick runs out of graphics buffers (EMFILE) after enough tunes. Vega's reference pattern: a KeplerVideoSurfaceView gives a
surface handle in onSurfaceViewCreated; after `initialize()` the player gets `setSurfaceHandle(handle)`; before
`deinitialize()` it gets `clearSurfaceHandle(handle)`; onSurfaceViewDestroyed clears it too.

1. PlayerLike: add two OPTIONAL methods: `setSurfaceHandle?(handle: string): void;` and
   `clearSurfaceHandle?(handle: string): void;`.

2. PlayerController: add private fields `surface: string | null = null` (the view's handle, if it exists) and
   `attached: string | null = null` (the handle the current player was given).
   - New public `attachSurface(handle: string): void`: sets `surface = handle`; if there is a current player that has
     finished `initialize()` (track this with a private boolean `initialised`, set true right after a successful
     initialize of the current player and false whenever `current` changes) and `attached !== handle`, call
     `this.giveSurface(player, handle)`.
   - New public `detachSurface(handle: string): void`: if `attached === handle` and there is a current player, call its
     `clearSurfaceHandle?.(handle)` in try/catch and set `attached = null`; if `surface === handle`, set `surface = null`.
   - private `giveSurface(player, handle)`: try { player.setSurfaceHandle?.(handle); this.attached = handle } catch
     { /* the platform's message is not kept */ }.
   - In `play()`: right after the successful `await player.initialize()` and the stale check that follows it (and before
     anything else), set `initialised = true`, and if `surface !== null`, call `giveSurface(player, surface)`.
   - In `release()`: before `player.pause()`, if `attached !== null`, call `player.clearSurfaceHandle?.(attached)` in
     try/catch, then `attached = null`; also set `initialised = false`.
   Keep every other behaviour unchanged.

3. Tests (jest), copying the minimal fake-player approach from playerController.transport.test.ts (copy, do not export):
   a fake player recording setSurfaceHandle / clearSurfaceHandle calls in order with the order of initialize/deinitialize.
   - attachSurface before start: the player gets setSurfaceHandle(handle) after initialize.
   - attachSurface after start: the current player gets it then.
   - stop(): clearSurfaceHandle(handle) happens before deinitialize.
   - a second start: the first player is cleared and deinitialised before the second gets setSurfaceHandle.
   - detachSurface(handle): clears it on the current player; a later start does not set any handle.
   - a player without the optional methods works (no throw).
