import {
  VideoPlayer,
  W3CLibPolyfill,
} from "@amazon-devices/react-native-w3cmedia";
import type { IComponentInstance } from "@amazon-devices/react-native-kepler";
import type { PlayerPlatform } from "./playerController";
import type { LiveMediaControlHandler } from "./liveMediaControls";
import { quietPlatformLogs } from "./platformLogging";
import { createShakaEngine } from "./shakaEngine";

// The one place that touches `@amazon-devices/react-native-w3cmedia` (2.3.5; MSE mode, as measured in the
// player spike, commit 9c821d3 on branch issue-9-player-spike) and Shaka. Only the real `VideoPlayer` and Shaka need the device or the virtual device to run.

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
      // Shaka attaches the media source through `URL.createObjectURL`, which this polyfill provides.
      W3CLibPolyfill.install();
      installed = true;
    }
    const player = new VideoPlayer();
    // Each new player resets the media package's log level; turn it down again (platformLogging.ts, #149).
    quietPlatformLogs();
    return player;
  },
  createEngine: (player, source) => createShakaEngine(player, source),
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
