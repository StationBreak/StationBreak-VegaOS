import {
  MediaSource,
  VideoPlayer,
  W3CLibPolyfill,
} from "@amazon-devices/react-native-w3cmedia";
import type { IComponentInstance } from "@amazon-devices/react-native-kepler";
import type { MediaSourceLike, PlayerPlatform } from "./playerController";
import type { LiveMediaControlHandler } from "./liveMediaControls";

// The one place that touches `@amazon-devices/react-native-w3cmedia` (2.3.5; MSE mode, as measured in
// docs/spikes/vega-player.md). Compiled only: it needs the device or the virtual device to run.

let installed = false;

// Who takes the platform's media controls for each new player (#131): the live screen sets it while it is on screen.
let controlsTarget: {
  readonly componentInstance: IComponentInstance;
  readonly handler: LiveMediaControlHandler;
} | null = null;

/** Sets (or, with null, clears) where the media controls of the players made from now on are routed. */
export function setMediaControlTarget(
  target: {
    readonly componentInstance: IComponentInstance;
    readonly handler: LiveMediaControlHandler;
  } | null,
): void {
  controlsTarget = target;
}

/** Clears the target only when it still routes to `handler`: another screen's target is left alone. */
export function clearMediaControlTarget(
  handler: LiveMediaControlHandler,
): void {
  if (controlsTarget?.handler === handler) controlsTarget = null;
}

export const w3cPlatform: PlayerPlatform<VideoPlayer> = {
  createPlayer: () => {
    if (!installed) {
      // Makes `URL.createObjectURL(mediaSource)` work.
      W3CLibPolyfill.install();
      installed = true;
    }
    return new VideoPlayer();
  },
  createMediaSource: () => new MediaSource() as unknown as MediaSourceLike,
  createObjectUrl: (source) =>
    (
      URL as unknown as { createObjectURL(source: unknown): string }
    ).createObjectURL(source),
  revokeObjectUrl: (url) => {
    try {
      (
        URL as unknown as { revokeObjectURL(url: string): void }
      ).revokeObjectURL(url);
    } catch {
      // The polyfill may not track it; nothing else holds it.
    }
  },
  focusControls: (player) => {
    const target = controlsTarget;
    if (target === null) return;
    player
      .setMediaControlFocus(target.componentInstance, target.handler)
      .catch(() => {
        // The platform's own controls stay in charge; the app's keys still work.
      });
  },
};
