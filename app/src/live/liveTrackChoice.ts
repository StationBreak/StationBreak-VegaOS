import type { PlayingTracks, TrackPickerChoice } from "@stationbreak/core";
import type { ChooseVerdict } from "./playbackSource";

// What the live screen offers the picker UI (#88): what plays now, and a way to choose a row. The pickers (the banner's
// chips and overlays) are the UI's; this is the logic under them. No React or Vega imports. The note for whoever builds the
// UI is docs/track-pickers-ui.md.

/** What a choose came to. */
export interface ChooseOutcome {
  /**
   * The source's verdict (`applied`, `unchanged`, `stale`: rebuild the pickers from `playing()`, or `busy`: nothing is
   * chosen on right now), or `ignored` when the screen was not in a state to retune (in the background, signing out, the
   * guide open, nothing playing, or a source with nothing to choose from): nothing was asked of the source.
   */
  readonly result: ChooseVerdict | "ignored";
  /** True when the stream was described again at the current position for the choice (only for `applied`). */
  readonly retuned: boolean;
  /**
   * Settles when the device has kept the choice for the next programme (true), or could not (false: it still plays for
   * this programme). The choice does not wait for it. Never rejects; settles within a few seconds. Already true for
   * anything but `applied`.
   */
  readonly kept: Promise<boolean>;
}

export interface TrackChooser {
  /** What plays now, for `trackPickers`; null when nothing does (a card, off air, a stream being described). */
  playing(): PlayingTracks | null;
  /**
   * Chooses a picker row for the programme on air: it plays from the current position at once (the stream is described
   * again there, as for a seek), and is kept on the device for the next programme (never written to the server).
   */
  choose(choice: TrackPickerChoice): ChooseOutcome;
}
