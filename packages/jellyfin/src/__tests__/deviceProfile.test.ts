// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import {
  Codecs,
  type UserId,
  deviceCapabilities,
  playbackRequest,
  userId,
  videoCodecSupport,
  type VideoCodecSupport,
} from "@stationbreak/core";

import { playbackInfoBody, playbackTicks } from "../deviceProfile";

const USER = userId("user0001");

function h264(
  profiles: string[] = ["high", "main"],
  maxLevel: number | null = 41,
): VideoCodecSupport {
  return videoCodecSupport(
    Codecs.H264,
    new Set(profiles),
    maxLevel,
    1920,
    1080,
    8,
    new Set<string>(),
  );
}

function hevc(): VideoCodecSupport {
  return videoCodecSupport(
    Codecs.HEVC,
    new Set<string>(),
    null,
    3840,
    2160,
    10,
    new Set(["hdr10"]),
  );
}

function caps(
  videoCodecs: VideoCodecSupport[] = [h264(), hevc()],
  decoders: string[] = ["aac", "mp3", "ac3"],
  passthrough: string[] = ["ac3"],
  containers: string[] = ["mp4", "mkv"],
) {
  return deviceCapabilities(
    new Set(containers),
    videoCodecs,
    new Set(decoders),
    new Set(passthrough),
    6,
    20_000_000,
  );
}

type Json = Record<string, unknown>;

function body(
  start: bigint,
  audio: number | null,
  subtitle: number | null,
  force: boolean,
  c = caps(),
): { text: string; parsed: Json } {
  const text = playbackInfoBody(
    playbackRequest(c, start, audio, subtitle, force),
    USER,
  );
  return { text, parsed: JSON.parse(text) as Json };
}

describe("playbackTicks", () => {
  test("is 10,000 ticks a millisecond, never negative, exact above 2^53 and capped at a signed 64-bit value", () => {
    expect(playbackTicks(0n)).toBe(0n);
    expect(playbackTicks(1n)).toBe(10_000n);
    expect(playbackTicks(-1n)).toBe(0n);
    expect(playbackTicks(-(10n ** 30n))).toBe(0n);
    expect(playbackTicks(900_000_000_000_001n)).toBe(
      9_000_000_000_000_010_000n,
    );
    expect(playbackTicks(2n ** 60n)).toBe(2n ** 63n - 1n);
    expect(playbackTicks(922_337_203_685_477n)).toBe(
      9_223_372_036_854_770_000n,
    );
    expect(playbackTicks(922_337_203_685_478n)).toBe(2n ** 63n - 1n);
  });
});

describe("playbackInfoBody", () => {
  test("members and order match the reference, with the user and the start", () => {
    const { parsed } = body(90_000n, 2, 3, false);
    expect(Object.keys(parsed)).toEqual([
      "UserId",
      "StartTimeTicks",
      "AudioStreamIndex",
      "SubtitleStreamIndex",
      "MaxStreamingBitrate",
      "EnableDirectPlay",
      "EnableDirectStream",
      "EnableTranscoding",
      "AllowVideoStreamCopy",
      "AllowAudioStreamCopy",
      "AutoOpenLiveStream",
      "DeviceProfile",
    ]);
    expect(parsed.UserId).toBe("user0001");
    expect(parsed.StartTimeTicks).toBe(900_000_000);
    expect(parsed.AudioStreamIndex).toBe(2);
    expect(parsed.SubtitleStreamIndex).toBe(3);
    expect(parsed.MaxStreamingBitrate).toBe(20_000_000);
    expect(parsed.EnableDirectPlay).toBe(true);
    expect(parsed.EnableDirectStream).toBe(true);
    expect(parsed.EnableTranscoding).toBe(true);
    expect(parsed.AllowVideoStreamCopy).toBe(true);
    expect(parsed.AllowAudioStreamCopy).toBe(true);
    expect(parsed.AutoOpenLiveStream).toBe(false);
  });

  test("a null track is left out, and index 0 is not null", () => {
    const none = body(0n, null, null, false).parsed;
    expect("AudioStreamIndex" in none).toBe(false);
    expect("SubtitleStreamIndex" in none).toBe(false);
    const zero = body(0n, 0, 0, false).parsed;
    expect(zero.AudioStreamIndex).toBe(0);
    expect(zero.SubtitleStreamIndex).toBe(0);
  });

  test("forceTranscode turns off direct play, direct stream and video copy only", () => {
    const { parsed } = body(0n, null, null, true);
    expect(parsed.EnableDirectPlay).toBe(false);
    expect(parsed.EnableDirectStream).toBe(false);
    expect(parsed.AllowVideoStreamCopy).toBe(false);
    expect(parsed.EnableTranscoding).toBe(true);
    expect(parsed.AllowAudioStreamCopy).toBe(true);
  });

  test("a start whose ticks pass 2^53 keeps every digit, as a JSON number, and never passes int64", () => {
    const { text } = body(900_000_000_000_001n, null, null, false);
    expect(text).toContain('"StartTimeTicks":9000000000000010000,');
    const huge = body(2n ** 70n, null, null, false).text;
    expect(huge).toContain(`"StartTimeTicks":${2n ** 63n - 1n},`);
  });

  test("a zero start is written as 0", () => {
    const { text } = body(0n, null, null, false);
    expect(text).toContain('"StartTimeTicks":0,');
  });

  test("is compact JSON with no whitespace between tokens", () => {
    const { text } = body(0n, null, null, false);
    expect(text).not.toMatch(/[:,]\s/);
    expect(text.startsWith('{"UserId":"user0001","StartTimeTicks":0,')).toBe(
      true,
    );
  });

  test("the direct-play profile lists sorted containers, codecs in the device's order and sorted audio", () => {
    const profile = body(
      0n,
      null,
      null,
      false,
      caps(undefined, ["mp3", "aac", "ac3"], ["ac3"], ["mkv", "mp4"]),
    ).parsed.DeviceProfile as Json;
    expect(profile.Name).toBe("StationBreak");
    expect(profile.MaxStreamingBitrate).toBe(20_000_000);
    expect(profile.DirectPlayProfiles).toEqual([
      {
        Container: "mkv,mp4",
        Type: "Video",
        VideoCodec: "h264,hevc",
        AudioCodec: "aac,ac3,mp3",
      },
    ]);
    expect(profile.ContainerProfiles).toEqual([]);
  });

  test("a passthrough codec the device can't decode is still playable: it joins the direct-play audio list", () => {
    const profile = body(
      0n,
      null,
      null,
      false,
      caps(undefined, ["aac"], ["eac3", "dts"]),
    ).parsed.DeviceProfile as Json;
    expect((profile.DirectPlayProfiles as Json[])[0].AudioCodec).toBe(
      "aac,dts,eac3",
    );
    expect((profile.TranscodingProfiles as Json[])[0].AudioCodec).toBe(
      "aac,dts,eac3",
    );
    const limited = (profile.CodecProfiles as Json[]).filter(
      (c) => c.Type === "VideoAudio",
    );
    expect(limited).toHaveLength(1);
    expect(limited[0].Codec).toBe("aac");
  });

  test("a video level of 0 is still a limit", () => {
    const profile = body(0n, null, null, false, caps([h264(["main"], 0)]))
      .parsed.DeviceProfile as Json;
    const conditions = (profile.CodecProfiles as Json[])[0]
      .Conditions as Json[];
    expect(conditions.find((c) => c.Property === "VideoLevel")?.Value).toBe(
      "0",
    );
  });

  test("hand-built inputs that skip the factories are refused", () => {
    const request = playbackRequest(caps(), 0n, null, null, false);
    const forgedUser = { value: 'a"b' } as UserId;
    expect(() => playbackInfoBody(request, forgedUser)).toThrow();
    const forgedCodec = {
      ...request,
      capabilities: {
        ...request.capabilities,
        containers: new Set(["mp4,mkv|x"]),
      },
    };
    expect(() => playbackInfoBody(forgedCodec, USER)).toThrow();
    const forgedStart = { ...request, start: -1n };
    expect(() => playbackInfoBody(forgedStart, USER)).toThrow();
  });

  test("a track index or bitrate that is not a whole number is refused, not written as invalid JSON", () => {
    const withIndex = (n: number) =>
      playbackInfoBody(playbackRequest(caps(), 0n, n, null, false), USER);
    for (const bad of [Number.NaN, Infinity, -Infinity, 2.5]) {
      expect(() => withIndex(bad)).toThrow(RangeError);
    }
    expect(() =>
      playbackInfoBody(
        playbackRequest(
          deviceCapabilities(
            new Set(["mp4"]),
            [h264()],
            new Set(["aac"]),
            new Set<string>(),
            6,
            Number.NaN,
          ),
          0n,
          null,
          null,
          false,
        ),
        USER,
      ),
    ).toThrow(RangeError);
    expect(JSON.parse(withIndex(7)).AudioStreamIndex).toBe(7);
  });

  test("no direct-play profile without containers or without video codecs", () => {
    const none = (c: ReturnType<typeof caps>) =>
      (body(0n, null, null, false, c).parsed.DeviceProfile as Json)
        .DirectPlayProfiles;
    expect(none(caps(undefined, ["aac"], [], []))).toEqual([]);
    expect(none(caps([], ["aac"], [], ["mp4"]))).toEqual([]);
  });

  test("the transcoding profile is HLS with H.264, AAC plus the passthrough codecs, and text numbers", () => {
    const profile = body(0n, null, null, false).parsed.DeviceProfile as Json;
    expect(profile.TranscodingProfiles).toEqual([
      {
        Container: "ts",
        Type: "Video",
        Protocol: "hls",
        VideoCodec: "h264",
        AudioCodec: "aac,ac3",
        Context: "Streaming",
        MaxAudioChannels: "6",
        BreakOnNonKeyFrames: true,
      },
    ]);
  });

  test("every video codec profile refuses an interlaced stream, but not one that does not say (IsRequired false, as Jellyfin web does)", () => {
    const profile = body(0n, null, null, false).parsed.DeviceProfile as Json;
    const videos = (profile.CodecProfiles as Json[]).filter(
      (entry) => entry.Type === "Video",
    );
    expect(videos.length).toBeGreaterThan(0);
    for (const entry of videos) {
      const conditions = entry.Conditions as Json[];
      expect(conditions.filter((c) => c.Property === "IsInterlaced")).toEqual([
        {
          Condition: "NotEquals",
          Property: "IsInterlaced",
          Value: "true",
          IsRequired: false,
        },
      ]);
      // Every other condition stays required; the optional ones are named here, so a later one is added to this list on purpose.
      const optional = new Set(["IsInterlaced"]);
      for (const c of conditions) {
        expect(c.IsRequired).toBe(!optional.has(c.Property as string));
      }
    }
  });

  test("codec profiles: one per video codec with text-valued conditions, then the audio the sink can't take", () => {
    const profile = body(0n, null, null, false).parsed.DeviceProfile as Json;
    expect(profile.CodecProfiles).toEqual([
      {
        Type: "Video",
        Codec: "h264",
        Conditions: [
          {
            Condition: "EqualsAny",
            Property: "VideoProfile",
            Value: "high|main",
            IsRequired: true,
          },
          {
            Condition: "LessThanEqual",
            Property: "VideoLevel",
            Value: "41",
            IsRequired: true,
          },
          {
            Condition: "LessThanEqual",
            Property: "Width",
            Value: "1920",
            IsRequired: true,
          },
          {
            Condition: "LessThanEqual",
            Property: "Height",
            Value: "1080",
            IsRequired: true,
          },
          {
            Condition: "LessThanEqual",
            Property: "VideoBitDepth",
            Value: "8",
            IsRequired: true,
          },
          {
            Condition: "NotEquals",
            Property: "IsInterlaced",
            Value: "true",
            IsRequired: false,
          },
        ],
      },
      {
        Type: "Video",
        Codec: "hevc",
        Conditions: [
          {
            Condition: "LessThanEqual",
            Property: "Width",
            Value: "3840",
            IsRequired: true,
          },
          {
            Condition: "LessThanEqual",
            Property: "Height",
            Value: "2160",
            IsRequired: true,
          },
          {
            Condition: "LessThanEqual",
            Property: "VideoBitDepth",
            Value: "10",
            IsRequired: true,
          },
          {
            Condition: "NotEquals",
            Property: "IsInterlaced",
            Value: "true",
            IsRequired: false,
          },
        ],
      },
      {
        Type: "VideoAudio",
        Codec: "aac,mp3",
        Conditions: [
          {
            Condition: "LessThanEqual",
            Property: "AudioChannels",
            Value: "6",
            IsRequired: true,
          },
        ],
      },
    ]);
  });

  test("baseline also lists constrained baseline, keeping its space (only the HLS URL strips it); no audio limit entry when the sink takes every decoder", () => {
    const profile = body(
      0n,
      null,
      null,
      false,
      caps([h264(["baseline"], null)], ["ac3"], ["ac3"]),
    ).parsed.DeviceProfile as Json;
    const [video, ...rest] = profile.CodecProfiles as Json[];
    expect((video.Conditions as Json[])[0].Value).toBe(
      "baseline|constrained baseline",
    );
    expect(
      (video.Conditions as Json[]).some((c) => c.Property === "VideoLevel"),
    ).toBe(false);
    expect(rest).toEqual([]);
  });

  test("subtitle profiles: text embedded, WebVTT external, pictures encoded, in the vocabulary's order", () => {
    const profile = body(0n, null, null, false).parsed.DeviceProfile as Json;
    const list = profile.SubtitleProfiles as {
      Format: string;
      Method: string;
    }[];
    const text = [...Codecs.TEXT_SUBTITLES];
    const pictures = [...Codecs.IMAGE_SUBTITLES];
    expect(list).toEqual([
      ...text.map((Format) => ({ Format, Method: "Embed" })),
      { Format: "vtt", Method: "External" },
      ...pictures.map((Format) => ({ Format, Method: "Encode" })),
    ]);
  });

  test("the body carries no token, server address or device id", () => {
    const { text } = body(0n, 1, 2, true);
    for (const banned of [
      "Token",
      "token",
      "http",
      "DeviceId",
      "Authorization",
    ]) {
      expect(text).not.toContain(banned);
    }
  });
});
