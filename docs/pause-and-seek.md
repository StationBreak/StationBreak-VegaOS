# Pause and seek on live: where the port differs from the reference (#87)

The reference's spec is ADR-0021 ("Pause, go back and skip ahead on a live channel", read at `REFERENCE_COMMIT`). Keys,
the state model and the catch-up rule are in `app/src/live/transport/` and `liveKeys.ts`. What a pause and a seek tell the
server is in `app/src/live/report/` (`LiveReporting`, wired from `LiveScreen.applyTransport`): while paused, check-ins
carry `IsPaused=true` at the safe position for `pauseReportMax` (5 minutes), then go silent, and a play after the silence
sends a fresh Playing; watched time is the union of the media intervals played, so a pause, a seek's gap and a rewatch
are not counted. The server is only ever told the safe position (ADR-0018); the player's real position goes to the
watched-time ledger and nowhere else.

#87 stays open for what is below.

## Differences, on purpose

- **A return from the background joins live; the paused place is not kept (ADR-0021, decision 5).** The reference keeps
  a paused place for 60 minutes after the screen stops. On Vega the app releases the player and the server transcode when
  it goes to the background (`BackgroundGate`, #165), as Amazon's media-app rules require, and a return tunes the channel
  again live (the proposal in #164). The default stays live; Boss may revisit it.
- **A seek re-describes the item from the new offset; it does not use the player's native seek (decision 6).** The
  reference seeks inside the existing HLS playlist. Here a seek asks the source to describe the item again from the target
  (`startAt`), which starts a new transcode and a new player, so it is slower than a native seek. Whether a native seek in
  the Shaka and `VideoPlayer` playlist works on a stick is unverified. A consequence: a seek made while paused plays from
  the new place (the new player starts playing), where the reference stays paused. The reporter is told the truth (the
  resume is reported before the landing), and the transport's own "paused" state is the part that still disagrees.

Also covered: a seek made before the first picture has played (no visit is open yet) moves where the block counts from, so
the ledger stays in the player's coordinates; and a pause by the platform's audio focus (#199) is a pause for the ledger,
so those minutes are not watched time.

Known gaps in the reporting, all on the under-counting side (so they cannot mark an item played too early): a pause pressed
before the first picture of a visit has played is dropped by the reporter (no open visit yet); a `Resumed` after a failed
play takes its start position from the original tune, so a seek that failed and was retried counts from the retry's
landing (tested), not from where the failed one was aimed; `seeked` uses the position the seek was aimed at, not the one
the player really landed on (a segment's worth at most).

The ledger's coordinates (#208; fixed whenever the player can report its position at the first picture, otherwise the old
estimate, and not yet checked on a stick): a visit starts counting at the first picture from **where the player really is**
at that picture (`LiveReporting.playing(positionMs)`, fed by `PlayerController.positionMs()` in `LiveScreen`), not from
`block.offsetMs + (now - tunedAt)`. So a seek made before the first picture, and a pause (the viewer's or the platform's)
before it, no longer shift the counted span ahead of the player. The real position stays in the in-memory ledger only: no
server call carries it (the server is told the safe position, ADR-0018 and #205; a test asserts it). When the player cannot
say where it is (`positionMs()` is null until the element reaches the position it was loaded at, about 5 s on the stick, #125;
if the first `playing` event fires in that window the visit silently falls back to the old estimate), or says something that is not
a finite, non-negative number, the old estimate is used. A retry after a failed play counts from the retry's real position
too. Still true: `seeked` uses the position the seek was aimed at, not where the player lands (a segment's worth at most).

## Not built

- **For the design partner and Boss (UI):** Select while paused plays; the banner adds "Live" while behind; D-pad Left and
  Right scrub while paused (marked provisional in the ADR); the transport bar's look; transport keys ignored while a
  flip's number is still moving (they act on the old channel until the flip settles).
- **Diagnostics lines** (`SBLIVE seek`, `SBLIVE pause`): the transport actions are already traced (`transport`).

## Device checks, not run

- Native seek on a stick (above), and the seek's cost on a real server.
- Resume after pauses of 1, 5 and 15 minutes: the fresh Playing after the silence, and a slow first segment not read as a
  failure.
- The screensaver during a pause (A7 in #164): the app does not hold the screen on while paused.
- Back 10 s on real hardware.
