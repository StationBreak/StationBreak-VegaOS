// What a remote key does over the full-screen picture (the guide handles its own keys). Back is not here: it goes
// through the platform's back handler. No React or Vega imports.

export type PictureKey =
  | "flipUp"
  | "flipDown"
  | "banner"
  | "playPause"
  | "stepBack"
  | "stepAhead"
  /** Debug builds only: show the timings screen. */
  | "results";

/**
 * Up and Channel Up flip to the next higher channel, Down and Channel Down to the next lower (the reference's
 * `FlipDirection`). Select, Info and Menu show the banner. Play/Pause, Back 10 s and Ahead 30 s drive the transport
 * (spec 20): Vega OS 1.2 sends the step keys by raw name (`rewind`, `fastforward`), later releases by their named
 * forms (`skip_backward`, `skip_forward`), and both are accepted. `results` is for debug builds only.
 */
export function pictureKeyOf(
  eventType: string,
  debugBuild: boolean,
): PictureKey | null {
  switch (eventType) {
    case "up":
    case "channel_up":
      return "flipUp";
    case "down":
    case "channel_down":
      return "flipDown";
    case "select":
    case "info":
    case "menu":
      return "banner";
    case "playpause":
    case "play_pause":
    case "play":
    case "pause":
    case "media_play_pause":
      return "playPause";
    case "rewind":
    case "skip_backward":
      return "stepBack";
    case "fastforward":
    case "fast_forward":
    case "skip_forward":
      return "stepAhead";
    case "red":
    case "context_menu":
      return debugBuild ? "results" : null;
    default:
      return null;
  }
}
