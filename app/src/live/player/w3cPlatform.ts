import {
  MediaSource,
  VideoPlayer,
  W3CLibPolyfill,
} from "@amazon-devices/react-native-w3cmedia";
import type { MediaSourceLike, PlayerPlatform } from "./playerController";

// The one place that touches `@amazon-devices/react-native-w3cmedia` (2.3.5; MSE mode, as measured in
// docs/spikes/vega-player.md). Compiled only: it needs the device or the virtual device to run.

let installed = false;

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
};
