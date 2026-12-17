// What a remote key does over the full-screen picture (the guide handles its own keys). Back is not here: it goes
// through the platform's back handler. No React or Vega imports.

export type PictureKey =
  | "flipUp"
  | "flipDown"
  | "banner"
  /** Select: the Select banner with its buttons (Live, Last), or the plain banner when it has none (`actionsRow.ts`). */
  | "actions"
  /** Left and Right: move between the Select banner's buttons while it is up (the screen asks; they do nothing else). */
  | "left"
  | "right"
  /** Menu: the channel before this one, at once (and back again on the next press). */
  | "recall"
  | "playPause"
  /** Play and Pause alone (`ONE_WAY_PLAY_PAUSE`): Play only resumes, Pause only pauses. */
  | "play"
  | "pause"
  | "stepBack"
  | "stepAhead"
  /** The remote's Guide key: opens the guide over the picture, and closes it again (`GUIDE_KEY`). */
  | "guide"
  /** Debug builds only: show the timings screen. */
  | "results";

/**
 * Whether the Play and Pause keys are one-way, as the Fire's are (94c4c413, TransportKeys.kt:17-21: Media Play/Pause toggles, Media Play
 * only plays, Media Pause only pauses; BehindPlay.kt `act`: Play resumes only a paused picture, Pause pauses only a playing one). `false` is
 * the revert: both toggle.
 * OFF by default: the stick delivers KEY_PLAY, KEY_PAUSE and KEY_PLAYPAUSE all as the same event name, `play` (`tv:raw kind=play`), so with
 * one-way keys a playing picture could never be paused there. Whether a physical remote's single play/pause key arrives as `play` is not
 * known yet; turn this on once the real remote's names are (the one-way path stays tested through the `oneWayPlayPause` seam).
 */
export const ONE_WAY_PLAY_PAUSE = false;

/**
 * Whether the remote's Guide key toggles the guide, as the Fire's does (94c4c413, LiveKeys.kt:77 `key == Key.Guide ->
 * KeyAction.Guide(open = !up.guide)`: opens it from the picture and closes it from the guide, back to the picture). The key's name is
 * "guide" in the platform's list; a stick run shows the real name (`tv:raw`). `false` is the revert.
 */
export const GUIDE_KEY = true;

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
  oneWayPlayPause: boolean = ONE_WAY_PLAY_PAUSE,
): PictureKey | null {
  switch (eventType) {
    case "up":
    case "channel_up":
      return "flipUp";
    case "down":
    case "channel_down":
      return "flipDown";
    case "select":
      return "actions";
    case "info":
      return "banner";
    case "left":
      return "left";
    case "right":
      return "right";
    case "menu":
      return "recall";
    case "guide":
      return "guide";
    case "playpause":
    case "play_pause":
    case "media_play_pause":
      return "playPause";
    case "play":
      return oneWayPlayPause ? "play" : "playPause";
    case "pause":
      return oneWayPlayPause ? "pause" : "playPause";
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

/**
 * What OK, Left and Right mean on a picture that is paused (Fire v1.0.0 `overlayCommand` and `transportCommand`, `scrubbing`: paused
 * with no overlay up): OK plays it, and Left and Right step it back and ahead as the rewind and fast-forward keys do. Null for any
 * other key, and the caller asks only while paused, with nothing over the picture. The tune banner is not an overlay (Fire: "a tune
 * banner is nothing").
 */
export function pausedKeyOf(eventType: string): PictureKey | null {
  switch (eventType) {
    case "select":
      return "play";
    case "left":
      return "stepBack";
    case "right":
      return "stepAhead";
    default:
      return null;
  }
}
