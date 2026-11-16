Edit ONLY app/src/live/player/playerController.ts, and add tests in a NEW file
app/src/live/player/playerController.reuse.test.ts. Do not edit any other file. Keep the file's style (TypeScript strict,
no `any`, 2 spaces, double quotes, trailing commas, plain-English comments). Keep every existing trace() call as it is and
add no new trace calls. All existing tests must keep passing unchanged (the new behaviour is opt-in).

Why (issue #124): on the Vega stick the app runs out of file descriptors after about 30 tunes. Every tune creates a new
VideoPlayer, initializes it and deinitializes the old one; something native leaks per player. Reusing one initialized
player across tunes (a new MediaSource and object URL per tune, same player) is the direction Amazon gives.

1. PlayerControllerDeps: add an optional `reusePlayer?: boolean`. Default (undefined/false): behaviour exactly as now.

2. PlayerLike: add an OPTIONAL `removeEventListener?(type: string, listener: () => void): void;`.

3. When `reusePlayer` is true:
   - `start(target)`: instead of `release()` before `play()`, run a new private `retire()` and then `play()`, in the same
     job chain. `retire()`: if there is a current player: clear the watchdog timer; `pause()` it (try/catch); remove every
     listener the previous tune added (see below); revoke the previous tune's object URL (the URL is taken first and
     `objectUrl` set to null, exactly as `release()` does now, then `platform.revokeObjectUrl?.(url)` in try/catch); set
     `placed = false`. It does NOT deinitialize, does NOT clear the surface handle, does NOT call onPlayer(null), and keeps
     `current` and `initialised`.
   - `play()`: if `current !== null && initialised` (a kept player), skip creating, initializing, giving the surface,
     focusControls, onPlayer and the attach sleep; go straight to the per-tune part (listeners, MediaSource, src, play,
     feeder). Otherwise do the full path as now (and the player becomes the kept one).
   - `stop()`: unchanged: the full `release()` (clear surface, pause, deinitialize, revoke URL, current = null,
     initialised = false).
   - Per-tune listeners: every listener `play()` adds to the player for one tune ("error", "playing", and the debug
     "waiting", "ended", "timeupdate") is recorded in a private list `tuneListeners: Array<[string, () => void]>`;
     `retire()` and `release()` call `player.removeEventListener?.(type, listener)` for each (try/catch) and empty the
     list. Do this in both modes (it is harmless when a player is dropped anyway). The listeners keep their existing
     `stale()` checks.

4. Tests (playerController.reuse.test.ts), copying the minimal fake player / media source / failing fetch approach from
   playerController.transport.test.ts (copy, do not export), with the fake player counting initialize/deinitialize calls,
   recording src values, and supporting add/removeEventListener with a listener count; platform with createObjectUrl
   giving "blob:test-1", "blob:test-2", ... and revokeObjectUrl recording URLs:
   - reusePlayer true: two starts make ONE player, initialize called once, deinitialize not called; src set twice
     ("blob:test-1" then "blob:test-2"); "blob:test-1" revoked after the second start; listener count after the second
     start equals the count after the first (old ones removed).
   - reusePlayer true: stop() after two starts deinitializes the one player once and revokes "blob:test-2".
   - reusePlayer true: a start after stop() makes a new player (2 players total).
   - reusePlayer false (default): two starts make two players (as now).
