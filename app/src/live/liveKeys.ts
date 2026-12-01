// What a remote key does over the full-screen picture (the guide handles its own keys). Back is not here: it goes
// through the platform's back handler. No React or Vega imports.

export type PictureKey =
  | "flipUp"
  | "flipDown"
  | "banner"
  /** Menu: the channel before this one, at once (and back again on the next press). */
  | "recall"
  | "playPause"
  | "stepBack"
  | "stepAhead"
  /** Debug builds only: show the timings screen. */
  | "results";

/**
 * Up and Channel Up flip to the next higher channel, Down and Channel Down to the next lower (the reference's
 * `FlipDirection`). Select and Info show the banner; Menu tunes the channel before this one. Play/Pause, Back 10 s and Ahead 30 s drive the transport
 * (spec 20): Vega OS 1.2 sends the step keys by raw name (`rewind`, `fastforward`), later releases by their named
 * forms (`skip_backward`, `skip_forward`), and both are accepted. `results` is for debug builds only.
 */
/**
 * A trace word for a key event: only these names, else "other" (a key's name is the platform's text, never printed as it
 * is). For the keys the picture does not use, so a stick run shows whether Back, Guide, Home or Stop reach the screen.
 */
export function eventWordOf(eventType: string): string {
  switch (eventType) {
    case "back":
    case "guide":
    case "home":
    case "stop":
      return eventType;
    default:
      return "other";
  }
}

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
      return "banner";
    case "menu":
      return "recall";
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

/**
 * The digit a number key is, or null: the plain digit and the prefixed forms the platform may use (`digit5`, `num_5`, `numpad5`,
 * `number_5`, `key_5`), in any case. A Vega addition for typing a channel number (the Fire has none); the stick's `tv:raw` trace shows
 * which name its remote really sends.
 */
export function digitOf(eventType: string): number | null {
  const match = /^(?:(?:digit|num|numpad|number|key)_?)?([0-9])$/i.exec(
    eventType,
  );
  return match === null ? null : Number.parseInt(match[1], 10);
}
