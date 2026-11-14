import {
  Codecs,
  deviceCapabilities,
  videoCodecSupport,
  type DeviceCapabilities,
} from "@stationbreak/core";

// What the app tells the server this device can play. ASSUMED, NOT PROBED: the device capability probe is not built, so
// this is a conservative H.264 and AAC stereo profile that the Vega media source is expected to take, and it has not been
// checked against the device's own decoders. The bitrate is low on purpose: the first server stream is a demo on the
// virtual device, and a segment must fit in memory and arrive in time.

const MAX_STREAMING_BITRATE = 10_000_000;

export const VEGA_CAPABILITIES: DeviceCapabilities = deviceCapabilities(
  new Set([Codecs.MP4, Codecs.TS]),
  [
    videoCodecSupport(
      Codecs.H264,
      new Set([Codecs.MAIN, Codecs.HIGH]),
      41,
      1920,
      1080,
      8,
      new Set<string>(),
    ),
  ],
  new Set([Codecs.AAC]),
  new Set<string>(),
  2,
  MAX_STREAMING_BITRATE,
);
