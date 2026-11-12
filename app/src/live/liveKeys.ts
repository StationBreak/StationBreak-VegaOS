// What a remote key does over the full-screen picture (the guide handles its own keys). Back is not here: it goes
// through the platform's back handler. No React or Vega imports.

export type PictureKey =
  | "flipUp"
  | "flipDown"
  | "banner"
  /** Debug builds only: show the timings screen. */
  | "results";

/**
 * Up and Channel Up flip to the next higher channel, Down and Channel Down to the next lower (the reference's
 * `FlipDirection`). Select, Info and Menu show the banner. `results` is for debug builds only.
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
    case "red":
    case "context_menu":
      return debugBuild ? "results" : null;
    default:
      return null;
  }
}
