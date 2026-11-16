Wire pause, back 10 s and ahead 30 s into the Vega live screen (issue #87). The pure state machine already exists:
app/src/live/transport/liveTransport.ts (LiveTransport) and transportMath.ts. Do not change those two files. Edit ONLY these
files: app/src/live/liveKeys.ts, app/src/live/player/playerController.ts, app/src/live/LiveScreen.tsx, and add tests in a NEW
file app/src/live/liveKeys.test.ts and a NEW file app/src/live/player/playerController.transport.test.ts. Keep the existing
comment style (plain English, no marketing words). Never log URLs, titles, ids or tokens; trace() only fixed words and numbers.

1. liveKeys.ts: extend PictureKey with "playPause", "stepBack" and "stepAhead". In pictureKeyOf map:
   - "playpause", "play_pause", "play", "pause", "media_play_pause" -> "playPause"
   - "rewind", "skip_backward" -> "stepBack"
   - "fastforward", "fast_forward", "skip_forward" -> "stepAhead"
   (Vega OS 1.2 sends raw lower-case names such as fastforward and rewind; later releases send skip_forward and
   skip_backward; accept both.) Keep every existing mapping unchanged. Update the file's top comment.
   New test file liveKeys.test.ts (jest, same style as the other tests in app/src/live): every new name maps as listed,
   existing names unchanged ("up" -> flipUp, "select" -> banner, "red" -> results only in debug), and an unknown name -> null.

2. playerController.ts: add three public methods on PlayerController:
   - pause(): pauses the current player if there is one (try/catch, ignore errors).
   - resume(): calls play() on the current player if there is one (try/catch, ignore errors; play() may return a promise:
     catch its rejection too).
   - positionMs(): number | null: the current player's currentTime * 1000 rounded, or null when there is no current
     player or currentTime is not a finite number.
   New test file playerController.transport.test.ts: build a PlayerController with a fake platform the way
   playerController.test.ts does (read it and reuse its fake-making approach; copy the minimal helpers you need into the
   new file rather than exporting from the old test). Test: before start, pause/resume do nothing and positionMs() is
   null; after a start has made a player, pause() calls the player's pause, resume() calls its play, positionMs() reads
   currentTime (12.3456 s -> 12346), and a NaN currentTime gives null.

3. LiveScreen.tsx:
   - Add `const transport = useRef<LiveTransport | null>(null);` and a state `const [transportLine, setTransportLine] =
     useState("");`.
   - In playAir, when a "program" air is started (the branch that calls source.describe), create
     `transport.current = new LiveTransport({ startMs: air.blockStartMs, endMs: air.blockEndMs, itemId: air.itemId,
     mediaStartOffsetMs: air.offsetMs - (nowTune - air.blockStartMs) })`. For offAir and slate, and in every place the
     controller is stopped because nothing plays, set transport.current = null. Clear transportLine on every new air.
   - Factor the describe-and-start code of the program branch into a local helper `startAt(air, offsetMs, token)` used by
     playAir (with air.offsetMs) and by seeks, so a seek replays the same item from another media position without the
     banner, without a new reporting `tuned` call, and without touching the block timer.
   - A function `applyTransport(actions: TransportAction[])`:
       pause  -> controller.current?.pause()
       resume -> controller.current?.resume()
       seek   -> const token = ++tuneToken.current; startAt(<the current program air>, action.toMs, token)
                 (keep the current program air in a ref, e.g. `onAirNow`, set in playAir)
       goLive -> replay what is on the channel now at the schedule's position: const now = Date.now();
                 const air = onAirAt(refreshDays(now), channel, now); then force a restart even though the block is the
                 same one: set airing.current = null first, then playAir(air, true).
       catchUp -> the same as goLive (the next item starts where the schedule is for it).
     After applying, setTransportLine(transport.current?.line(Date.now(), controller.current?.positionMs() ?? null) ?? "").
   - Keys in the existing useTVEventHandler (picture only, guide closed):
       playPause on press (eventKeyAction 0, not repeats... treat every press event as one toggle only when it is not a
         repeat: keep a ref of the last pressed eventType and ignore a press whose eventType equals the last one until a
         release (eventKeyAction 1) of it arrives) -> applyTransport(transport.current.toggle(now, positionMs))
       stepBack / stepAhead on press -> applyTransport(transport.current.stepKey("back" | "ahead", now, positionMs,
         repeat)) where repeat is true when this press continues a held key (same rule as above: a press while the same
         key is still down is a repeat);
       on release (eventKeyAction 1) of stepBack/stepAhead -> applyTransport(transport.current.stepReleased(now)).
     The handler currently returns early on eventKeyAction === 1; keep that for every other key, but let releases of the
     step keys through. Nothing happens when transport.current is null.
   - A 500 ms interval (useEffect with cleanup) that, when transport.current is not null, calls
     applyTransport(transport.current.tick(Date.now(), controller.current?.positionMs() ?? null)).
   - The block timer: when it fires while transport.current?.behind is true, do not retune (the transport's tick catches
     up at the item's end); otherwise behave as now.
   - Show transportLine, when not empty, as a small text at the bottom-left of the picture (above the video, like the
     existing status text; reuse an existing text style from this file).
   - Import LiveTransport and the TransportAction type from "./transport/liveTransport".

Run nothing. Keep TypeScript strict-clean (no any), and keep prettier style (2 spaces, double quotes, trailing commas).
