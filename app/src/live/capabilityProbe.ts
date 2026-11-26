import {
  Codecs,
  deviceCapabilities,
  videoCodecSupport,
  type DeviceCapabilities,
  type VideoCodecSupport,
} from "@stationbreak/core";

// The device profile sent to Jellyfin, from the platform's own answer (#142): the W3C Media Capabilities query
// `decodingInfo` is asked a fixed ladder of codec, level and size questions, as the reference's CapabilityProbe reads the
// decoder list. Pure: the platform call is passed in. When the probe cannot run, or H.264 with AAC (the transcode
// target) is missing, the conservative table is used instead.

/** The part of a W3C media decoding configuration this probe sends (`decodingInfo` from react-native-w3cmedia). */
export interface DecodingQuery {
  readonly type: "media-source";
  readonly video: {
    readonly contentType: string;
    readonly width: number;
    readonly height: number;
    readonly bitrate: number;
    readonly framerate: number;
    readonly hasAlphaChannel: false;
  };
  readonly audio: {
    readonly contentType: string;
    readonly channels: string;
    readonly bitrate: number;
    readonly samplerate: number;
    readonly spatialRendering: false;
  };
}

/** The platform's answer; only `supported` is read. */
export interface DecodingAnswer {
  readonly supported: boolean;
}

export type DecodingInfo = (query: DecodingQuery) => Promise<DecodingAnswer>;

type VideoHalf = DecodingQuery["video"];
type AudioHalf = DecodingQuery["audio"];

const MAX_STREAMING_BITRATE = 10_000_000;

const FRAMERATE = 30;

const BASE_AUDIO: AudioHalf = {
  contentType: 'audio/mp4; codecs="mp4a.40.2"',
  channels: "2",
  bitrate: 128_000,
  samplerate: 48_000,
  spatialRendering: false,
};

const BASE_VIDEO: VideoHalf = {
  contentType: 'video/mp4; codecs="avc1.640028"',
  width: 1920,
  height: 1080,
  bitrate: 8_000_000,
  framerate: FRAMERATE,
  hasAlphaChannel: false,
};

export const FALLBACK_CAPABILITIES: DeviceCapabilities = deviceCapabilities(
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

export type ProbeOutcome = "probed" | "threw" | "noh264";

interface VideoRung {
  readonly contentType: string;
  readonly width: number;
  readonly height: number;
  readonly bitrate: number;
  readonly level: number | null;
}

interface DeepColor {
  /** The 10-bit contentType to ask about, given the rung that was kept. */
  readonly contentType: (rung: VideoRung) => string;
  /** The profiles to report if the 10-bit question is answered yes. */
  readonly profiles: ReadonlySet<string>;
}

interface VideoLadder {
  readonly codec: string;
  readonly profiles: ReadonlySet<string>;
  readonly bitDepth: number;
  readonly rungs: readonly VideoRung[];
  /** How to ask about a 10-bit form; absent when the codec has none. */
  readonly deep?: DeepColor;
}

const VIDEO_LADDERS: readonly VideoLadder[] = [
  {
    codec: Codecs.H264,
    profiles: new Set([Codecs.MAIN, Codecs.HIGH]),
    bitDepth: 8,
    rungs: [
      {
        contentType: 'video/mp4; codecs="avc1.640033"',
        width: 3840,
        height: 2160,
        bitrate: 20_000_000,
        level: 51,
      },
      {
        contentType: 'video/mp4; codecs="avc1.64002A"',
        width: 1920,
        height: 1080,
        bitrate: 10_000_000,
        level: 42,
      },
      {
        contentType: 'video/mp4; codecs="avc1.640028"',
        width: 1920,
        height: 1080,
        bitrate: 8_000_000,
        level: 40,
      },
      {
        contentType: 'video/mp4; codecs="avc1.64001F"',
        width: 1280,
        height: 720,
        bitrate: 5_000_000,
        level: 31,
      },
    ],
  },
  {
    codec: Codecs.HEVC,
    profiles: new Set([Codecs.MAIN]),
    bitDepth: 8,
    rungs: [
      {
        contentType: 'video/mp4; codecs="hvc1.1.6.L153.B0"',
        width: 3840,
        height: 2160,
        bitrate: 20_000_000,
        level: 153,
      },
      {
        contentType: 'video/mp4; codecs="hvc1.1.6.L123.B0"',
        width: 1920,
        height: 1080,
        bitrate: 10_000_000,
        level: 123,
      },
    ],
    deep: {
      contentType: (rung) => `video/mp4; codecs="hvc1.2.4.L${rung.level}.B0"`,
      profiles: new Set([Codecs.MAIN, Codecs.MAIN_10]),
    },
  },
  {
    codec: Codecs.AV1,
    profiles: new Set<string>(),
    bitDepth: 8,
    rungs: [
      {
        contentType: 'video/mp4; codecs="av01.0.12M.08"',
        width: 3840,
        height: 2160,
        bitrate: 20_000_000,
        level: null,
      },
      {
        contentType: 'video/mp4; codecs="av01.0.08M.08"',
        width: 1920,
        height: 1080,
        bitrate: 10_000_000,
        level: null,
      },
    ],
    deep: {
      contentType: (rung) => rung.contentType.replace(/\.08"$/, '.10"'),
      profiles: new Set<string>(),
    },
  },
];

interface AudioProbe {
  readonly codec: string;
  readonly audio: AudioHalf;
}

const AUDIO_LADDERS: readonly AudioProbe[] = [
  { codec: Codecs.AAC, audio: BASE_AUDIO },
  {
    codec: Codecs.AC3,
    audio: {
      contentType: 'audio/mp4; codecs="ac-3"',
      channels: "6",
      bitrate: 448_000,
      samplerate: 48_000,
      spatialRendering: false,
    },
  },
  {
    codec: Codecs.EAC3,
    audio: {
      contentType: 'audio/mp4; codecs="ec-3"',
      channels: "6",
      bitrate: 640_000,
      samplerate: 48_000,
      spatialRendering: false,
    },
  },
];

const SURROUND_AUDIO: AudioHalf = {
  contentType: 'audio/mp4; codecs="mp4a.40.2"',
  channels: "6",
  bitrate: 384_000,
  samplerate: 48_000,
  spatialRendering: false,
};

function videoHalf(contentType: string, rung: VideoRung): VideoHalf {
  return {
    contentType,
    width: rung.width,
    height: rung.height,
    bitrate: rung.bitrate,
    framerate: FRAMERATE,
    hasAlphaChannel: false,
  };
}

async function ask(
  decodingInfo: DecodingInfo,
  video: VideoHalf,
  audio: AudioHalf,
): Promise<boolean> {
  const answer = await decodingInfo({ type: "media-source", video, audio });
  return answer.supported === true;
}

async function firstRung(
  decodingInfo: DecodingInfo,
  ladder: VideoLadder,
): Promise<VideoRung | null> {
  for (const rung of ladder.rungs) {
    const supported = await ask(
      decodingInfo,
      videoHalf(rung.contentType, rung),
      BASE_AUDIO,
    );
    if (supported) return rung;
  }
  return null;
}

/**
 * Asks the platform about this device's decoding support and turns the answers
 * into a profile. The questions go one at a time; anything other than an exact
 * `true` is a no.
 */
export async function probeCapabilities(decodingInfo: DecodingInfo): Promise<{
  readonly capabilities: DeviceCapabilities;
  readonly outcome: ProbeOutcome;
  /** For each codec found, the index of the ladder rung it was kept at (0 is the top); empty when the conservative table is used. */
  readonly rungs: readonly { readonly codec: string; readonly index: number }[];
}> {
  try {
    const videoCodecs: VideoCodecSupport[] = [];
    const rungs: { codec: string; index: number }[] = [];
    let h264Found = false;

    for (const ladder of VIDEO_LADDERS) {
      const rung = await firstRung(decodingInfo, ladder);
      if (rung === null) continue;

      let profiles = ladder.profiles;
      let bitDepth = ladder.bitDepth;

      const deep = ladder.deep;
      if (deep !== undefined) {
        const supported = await ask(
          decodingInfo,
          videoHalf(deep.contentType(rung), rung),
          BASE_AUDIO,
        );
        if (supported) {
          profiles = deep.profiles;
          bitDepth = 10;
        }
      }

      if (ladder.codec === Codecs.H264) h264Found = true;
      rungs.push({ codec: ladder.codec, index: ladder.rungs.indexOf(rung) });

      videoCodecs.push(
        videoCodecSupport(
          ladder.codec,
          profiles,
          rung.level,
          rung.width,
          rung.height,
          bitDepth,
          new Set<string>(),
        ),
      );
    }

    const audioDecoders = new Set<string>();
    let aacFound = false;
    for (const probe of AUDIO_LADDERS) {
      const supported = await ask(decodingInfo, BASE_VIDEO, probe.audio);
      if (supported) {
        audioDecoders.add(probe.codec);
        if (probe.codec === Codecs.AAC) aacFound = true;
      }
    }

    const surround = await ask(decodingInfo, BASE_VIDEO, SURROUND_AUDIO);

    if (!h264Found || !aacFound) {
      return {
        capabilities: FALLBACK_CAPABILITIES,
        outcome: "noh264",
        rungs: [],
      };
    }

    return {
      capabilities: deviceCapabilities(
        new Set([Codecs.MP4, Codecs.TS]),
        videoCodecs,
        audioDecoders,
        new Set<string>(),
        surround ? 6 : 2,
        MAX_STREAMING_BITRATE,
      ),
      outcome: "probed",
      rungs,
    };
  } catch {
    return { capabilities: FALLBACK_CAPABILITIES, outcome: "threw", rungs: [] };
  }
}
