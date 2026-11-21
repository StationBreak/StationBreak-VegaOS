import type { PlayingTracks, TrackPickerChoice } from "@stationbreak/core";
import type { ChooseResult } from "./playbackSource";

// What the live screen offers the picker UI (#88): what plays now, and a way to choose a row. The pickers (the banner's
// chips and overlays) are the UI's; this is the logic under them. No React or Vega imports.

/** What a choose came to: the source's verdict, or `ignored` when the screen is not in a state to retune (nothing was done). */
export type ChooseOutcome = ChooseResult | "ignored";

export interface TrackChooser {
  /** What plays now, for `trackPickers`; null when nothing does (a card, off air, a source with nothing to choose from). */
  playing(): PlayingTracks | null;
  /**
   * Chooses a picker row for the programme on air. The choice is kept on the device for the next programme (never written
   * to the server) and plays from the current position: the stream is described again there, as for a seek. `unchanged`
   * and `stale` do nothing; `ignored` means the screen could not act (in the background, signing out, the guide open,
   * nothing playing).
   */
  choose(choice: TrackPickerChoice): Promise<ChooseOutcome>;
}
