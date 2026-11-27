// Defaults for the live screen (issue #9: timings as configurable defaults).

/** How long the channel banner stays after a tune. */
export const BANNER_MS = 4000;
/** How long a flip waits for another press before the player is retuned. */
export const SETTLE_MS = 400;
/** How long a tune may go without a first picture before it is a timeout (the Fire's PLAYING_TIMEOUT, 20 s; not retried). */
export const PLAY_TIMEOUT_MS = 20_000;
/** How often the guide's now-line moves. */
export const CLOCK_TICK_MS = 60_000;
/** Time for the video surface to attach to a new player (the player spike's value; not tuned). */
export const SURFACE_ATTACH_MS = 1500;
