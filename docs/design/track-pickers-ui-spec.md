# Track pickers: what the UI needs from core (#88)

For the UI session that builds the Audio, Subtitles and Version pickers in the existing StationBreak style. This is the
input and output of core as the code stands today, the calls, the states the UI must show, the keys, and what core still
lacks. It adds no UI. The wiring contract (the `trackChooser` ref, the result words) is in
[`../track-pickers-ui.md`](../track-pickers-ui.md); this note does not repeat it.

Sources: `packages/core/src/tracks/trackPickers.ts`, `app/src/live/{liveTrackChoice,serverPlayback,LiveScreen,liveKeys}.ts(x)`,
and the reference's `BACKLOG.md` S1.3.5 and `docs/design/live-banner-and-tracks.md` (B2, B3) at `REFERENCE_COMMIT`.

## Input: `trackPickers(playing: PlayingTracks): TrackPickers`

Pure; the same stream gives the same answer. `PlayingTracks` comes from `trackChooser.current.playing()`:

| Field | Meaning |
| --- | --- |
| `sources` | The versions the server offered for the item. |
| `sourceId` | The version that plays. A `sourceId` not in `sources` makes every picker read `unknown`. |
| `audioIndex` | The audio stream that plays, or `null` when the server's default does. |
| `subtitle` | The carry result: `off`, `track` (an index) or `serverDefault` (the version's own default shows). Pass it as it is. |
| `transcoding` | True when the server re-encodes the video: a stream whose video the server cannot copy, or one that fell back (`FORCE_TRANSCODE` in serverPlayback.ts forces every stream). |

`playing()` is `null` while a stream is being described, on a card, and off air: draw no pickers then.

## Output: `TrackPickers`

`{ audio, subtitles, version, transcoding }`. Each picker is `{ chip, rows, focusRow }`.

- `chip.label` is an identifier (`Audio` | `Subtitles` | `Version`); the UI owns the word it shows.
- `chip.value` is `text` (the label of the playing row) or a state the UI words itself (below).
- `chip.focusable` is false when there is nothing to choose between: one audio track, one version, no subtitle tracks.
- `rows[]`: `{ id, label, current, cost, choice }`. `id` is a stable list key. `label` is the reference's English words
  (language or "Unknown", then flags, layout, codec; "Off"; "Server default"; "Text" / "Picture"; a version is resolution,
  codec and the edition name). Labels are distinct within a picker (a clash gets "(2)"). `choice` is what to hand back.
- `focusRow` is the row to focus when the picker opens: the playing one, else the first.
- Subtitles rows are fixed in shape: `Off` first, each track, `Server default` last. `Server default` is an action and is
  never `current`: do not mark it.
- A stream's own title is never shown by core, so there is nothing to sanitise on the UI side for labels. Edition names are
  already stripped of control and direction characters and capped at 48 code points.

## States the UI must show

| `chip.value` | Where | Show |
| --- | --- | --- |
| `text` | any | The row's label. |
| `off` | Subtitles | "Off" (the viewer's choice, or nothing playing). The chip is focusable. |
| `none` | Audio, Subtitles | The item has no such track. Not focusable. "None" (the reference's `Subtitles  None`). |
| `unknown` | any | What plays is not known (no track named and no server default, an index the version lacks, or an unknown version). Not a row that is selected and invisible; say it plainly. |

`transcoding: true` means the UI puts its own word for it before the Version chip's text. Every row has `cost: "retune"`
today (see "What core lacks"), so the reference's rule applies: when every row of a picker pauses, say "brief pause" once
as a heading above the rows, not on each row.

## Calls

`trackChooser.current` (null until the first effect, and after unmount; null when the source has no tracks):

- `playing(): PlayingTracks | null`, pull only. Read it when a picker opens and after your own `choose`.
- `choose(row.choice): { result, retuned, kept }`. `result` is `applied` | `unchanged` | `stale` | `busy` | `ignored`;
  `applied` re-describes the stream at the current position, as a seek does. `kept` settles within a few seconds with
  true or false and never rejects. See `../track-pickers-ui.md` for what each word asks of the UI.

Hand `choose` the row's `choice` unchanged: what is kept is derived from the stream, never from the caller's fields.

## Keys

Picture keys (`pictureKeyOf`): `up` / `channel_up` flip up, `down` / `channel_down` flip down, `select` / `info` / `menu`
show the banner, play/pause, `rewind` / `skip_backward` and `fastforward` / `fast_forward` / `skip_forward` drive the
transport. Back goes through the platform's back handler.

The reference's rules (B2.4), which the UI session builds, because the screen does not know a picker is open:

- Right from the banner's Info/Last reaches the chips. OK on a focusable chip opens its picker over it, with focus on `focusRow`.
- Up/Down move in the picker and never flip channels while it is open. The step keys and play/pause are the UI's to
  decide; the reference leaves them with the transport.
- OK chooses and closes. Back closes the picker to its chip; Back again closes the banner.
- The banner's 4 s linger is suspended while a picker is open and re-arms when it closes.
- A row that is `current` does nothing when chosen (`unchanged`); do not close or rebuild for `busy`.

## What core still lacks

- **No change notification.** `playing()` is a pull; a flip, a retune or a choice made elsewhere is not pushed.
- **No overlay-open flag.** The keys, the linger and the flip keys cannot be suspended by the screen; the UI must do it.
- **Every switch is a re-tune** (`COST` in `trackPickers.ts`): the app forces a transcode, so an audio track is a different
  stream and a subtitle is a separate file added after the load. The reference's instant audio switch on a direct play does
  not exist here. One line per kind in `COST` is the place if a kind is proven instant on a stick.
- **No "Couldn't switch" state.** A failed re-describe shows the screen's failure card, not a fallback to the previous
  choice; the reference's "Couldn't switch, still English 5.1" chip is the UI's to build from `kept` and the next `playing()`.
- **System captioning (reference B2.2)** is not read: with the platform's captions on and no subtitle choice made, the
  reference treats it as "Subtitles: on". Not decided for this app.
- **In-stream (picture or embedded) subtitles** that the stream cannot show read as off, not as a selected invisible row.
- **No accessibility text.** Row and chip content descriptions (a merged node per row; a re-tuning row says it interrupts
  the picture) are the UI's.
- **Not a spec of the look.** Colours, sizes, focus style and the "SWITCHING AUDIO" snow label are the UI session's, in the
  existing style; the reference's `live-banner-and-tracks.md` is the guide for them.
