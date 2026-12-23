# The track pickers: what the UI session builds on (#88)

The Audio, Subtitles and Version pickers have a model (`trackPickers` in `@stationbreak/core`) and a logic layer on the
live screen. The chips, the overlay, the keys and the look are the UI's. This note is the contract between them.

## What the UI gets

- `trackPickers(playing)`: the three chips and the rows of each picker (chip text is the current row's label, or a state
  `off` / `none` / `unknown`; `row.choice` is what to hand back). See the model's header comment.
- `<LiveScreen trackChooser={ref} />`: while the screen is mounted, and only when the source has something to choose from
  (`PlaybackSource.tracks`), `ref.current` is a `TrackChooser`:
  - `playing(): PlayingTracks | null`: what plays now. Null while a stream is being described, on a card or off air.
  - `choose(row.choice): ChooseOutcome`: `{ result, retuned, kept }`.
    - `result`: `applied` (it plays from the current position at once), `unchanged` (it is what plays: do nothing),
      `stale` (the row was built from an old render: rebuild the pickers from a fresh `playing()`), `busy` (nothing is
      chosen on right now: a stream is being described or none plays; not a stale row, so do not rebuild or close the
      picker for it), `ignored` (the screen could not act: in the background, signing out, the guide open).
    - `retuned`: true only for `applied`: the stream was described again at the current position.
    - `kept`: a promise that settles once the new choice has played and the device has been asked, true when the device kept
      the choice for the next programme and false when it could not, or the choice did not play (it still plays for this
      programme if it did). The choice does not wait for it. It never rejects.

## What it does not do (the UI's job, or open)

- **Pull only.** `playing()` is read when asked; nothing notifies when it changes (a flip, a retune, a choice made from
  elsewhere). A picker that is open reads it when it opens and after its own `choose`, and treats `stale` as "rebuild".
- **The ref is filled in an effect.** `ref.current` is null until the first effect has run and again after unmount; a UI
  that reads it during render sees null on the first render.
- **No overlay-open flag.** The screen does not know a picker is open: the keys, the banner linger and the flip keys are
  the UI's to suspend while one is (the reference's B2.4: Up and Down move in the picker and never flip channels).
- **Switching label and "Couldn't switch" (built).** A choice that applies puts the tune banner up with "Switching audio",
  "Switching subtitles" or "Switching version" over the snow. When the picture plays the label becomes "Now" and the Select banner
  reopens on the chip used. If the new choice does not play (the describe fails or finds nothing, or the player fails or times
  out, after the tune's one fallback), the choice is undone (`Chosen.revert`) and the previous one is tuned again at the same place;
  its chip reads "Couldn't switch" and still names what plays. If that does not play either, the play is lost as any failed tune is.
- **A choice is kept only after it plays** (Fire `remember`): `Chosen.keep()` runs when the picture of the new choice plays, so
  `ChooseOutcome.kept` settles then (false for a switch that did not play, was overtaken, or ended with the screen).

## The re-describe is a seek (checked)

A choice plays by the same action a seek key does (`applyTransport` with a `seek` at the current position), except that it always describes the stream anew where a seek key moves the same player, so: the screen
goes to its loading state (`startAt`); playback reporting is told the seek began (`seeking`) and landed when the new picture
plays (`seeked`, with the place it was described from), so the watched time does not count the gap; a choice made while
paused stays paused on the new describe (tests in `LiveScreen.test.tsx`). One difference,
not a defect: a key seek goes through the transport's step logic, a choice does not, so the transport's own bookkeeping of
"how far behind" is not touched; the transport reads the player's position when it has one, and a stream described at the
current place is where it already was.
