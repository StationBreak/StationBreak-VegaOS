// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import {
  Codecs,
  deviceCapabilities,
  itemId,
  mediaSource,
  mediaSourceId,
  mediaStreamInfo,
  playSessionId,
  serverAddress,
  videoCodecSupport,
  type ItemId,
  type MediaSourceId,
  type ServerAddress,
  type StreamKind,
  type SubtitleDelivery,
} from "@stationbreak/core";

import { HlsUrls, transcodeAudio } from "../hlsUrls";

const ITEM = "0123456789abcdef0123456789abcdef";
const SOURCE = "fedcba9876543210fedcba9876543210";
const SESSION = "play-session-0001";

const address = serverAddress("Https", "media.example", 443);

function urls(
  addr: ServerAddress = address,
  withSession = true,
  item: ItemId = itemId(ITEM),
): HlsUrls {
  return new HlsUrls(addr, item, withSession ? playSessionId(SESSION) : null);
}

function parts(url: string): {
  path: string;
  query: [string, string][];
  raw: string;
} {
  const at = url.indexOf("?");
  const path = at < 0 ? url : url.slice(0, at);
  const raw = at < 0 ? "" : url.slice(at + 1);
  const query =
    raw === ""
      ? []
      : raw.split("&").map((pair): [string, string] => {
          const eq = pair.indexOf("=");
          return [
            decodeURIComponent(pair.slice(0, eq)),
            decodeURIComponent(pair.slice(eq + 1)),
          ];
        });
  return { path, query, raw };
}

function h264(
  profiles: string[],
  maxLevel: number | null = 41,
): ReturnType<typeof videoCodecSupport> {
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

function caps(
  videoCodecs = [h264(["high", "main"])],
  passthrough: string[] = [],
  maxBitrate = 40_000_000,
) {
  return deviceCapabilities(
    new Set(["mp4", "mkv"]),
    videoCodecs,
    new Set(["aac", "ac3", "eac3"]),
    new Set(passthrough),
    6,
    maxBitrate,
  );
}

const source = (defaultAudio: number | null = null) =>
  mediaSource(
    mediaSourceId(SOURCE),
    null,
    "mkv",
    null,
    true,
    true,
    true,
    [],
    defaultAudio,
  );

function stream(
  index: number,
  kind: StreamKind,
  codec: string | null,
  delivery: SubtitleDelivery | null,
) {
  return mediaStreamInfo(
    index,
    kind,
    codec,
    null,
    null,
    null,
    null,
    false,
    false,
    false,
    delivery,
  );
}

const asMap = (query: [string, string][]) => new Map(query);

describe("original", () => {
  test("is the static stream of the source under the item, with the play session", () => {
    const { path, query } = parts(urls().original(mediaSourceId(SOURCE)));
    expect(path).toBe(`https://media.example/Videos/${ITEM}/stream`);
    expect(query).toEqual([
      ["static", "true"],
      ["mediaSourceId", SOURCE],
      ["playSessionId", SESSION],
    ]);
  });

  test("leaves the play session out when there is none", () => {
    const { query } = parts(
      urls(address, false).original(mediaSourceId(SOURCE)),
    );
    expect(query.map(([k]) => k)).toEqual(["static", "mediaSourceId"]);
  });

  test("keeps a sub-path, a non-default port and an IPv6 host", () => {
    const sub = serverAddress("Http", "192.0.2.10", 8096, "/jf");
    expect(parts(urls(sub).original(mediaSourceId(SOURCE))).path).toBe(
      `http://192.0.2.10:8096/jf/Videos/${ITEM}/stream`,
    );
    const v6 = serverAddress("Https", "2001:db8::1", 443);
    expect(parts(urls(v6).original(mediaSourceId(SOURCE))).path).toBe(
      `https://[2001:db8::1]/Videos/${ITEM}/stream`,
    );
  });

  test("percent-encodes an id used as a path segment or a value", () => {
    const odd = { value: "a/b?c#d%e f" } as MediaSourceId;
    const text = urls().original(odd);
    expect(text).toContain("mediaSourceId=a%2Fb%3Fc%23d%25e%20f");
    const item = { value: "x/y?z" } as ItemId;
    expect(urls(address, true, item).original(mediaSourceId(SOURCE))).toContain(
      "/Videos/x%2Fy%3Fz/stream",
    );
  });
});

describe("hls", () => {
  test("carries the device's limits, the copy flags and no start time", () => {
    const text = urls().hls(source(), null, null, caps(), false);
    const { path, query } = parts(text);
    expect(path).toBe(`https://media.example/Videos/${ITEM}/master.m3u8`);
    const m = asMap(query);
    expect(m.get("MediaSourceId")).toBe(SOURCE);
    expect(m.get("PlaySessionId")).toBe(SESSION);
    expect(m.get("VideoCodec")).toBe("h264");
    expect(m.get("AudioCodec")).toBe("aac");
    expect(m.get("MaxAudioChannels")).toBe("6");
    expect(m.get("TranscodingMaxAudioChannels")).toBe("6");
    expect(m.get("MaxWidth")).toBe("1920");
    expect(m.get("MaxHeight")).toBe("1080");
    expect(m.get("h264-level")).toBe("41");
    expect(m.get("h264-profile")).toBe("high,main");
    expect(m.get("h264-videobitdepth")).toBe("8");
    expect(m.get("MaxStreamingBitrate")).toBe("40000000");
    expect(m.get("VideoBitrate")).toBe("39808000");
    expect(m.get("AudioBitrate")).toBe("192000");
    expect(m.get("SegmentContainer")).toBe("ts");
    expect(m.get("BreakOnNonKeyFrames")).toBe("True");
    expect(m.get("AllowVideoStreamCopy")).toBe("true");
    expect(m.get("AllowAudioStreamCopy")).toBe("true");
    expect(m.has("StartTimeTicks")).toBe(false);
    expect(m.has("AudioStreamIndex")).toBe(false);
    expect(m.has("SubtitleStreamIndex")).toBe(false);
  });

  test("the unverified options are off by default: an empty options object changes nothing", () => {
    const plain = urls().hls(source(2), null, null, caps(), false);
    expect(urls().hls(source(2), null, null, caps(), false, {})).toBe(plain);
    expect(
      urls().hls(source(2), null, null, caps(), false, {
        unverifiedFragmentedMp4: false,
        unverifiedNoAudio: false,
      }),
    ).toBe(plain);
  });

  test("unverifiedFragmentedMp4 changes only the segment container", () => {
    const base = parts(urls().hls(source(2), null, null, caps(), false)).query;
    const fmp4 = parts(
      urls().hls(source(2), null, null, caps(), false, {
        unverifiedFragmentedMp4: true,
      }),
    ).query;
    expect(asMap(fmp4).get("SegmentContainer")).toBe("mp4");
    expect(fmp4.filter(([k]) => k !== "SegmentContainer")).toEqual(
      base.filter(([k]) => k !== "SegmentContainer"),
    );
  });

  test("unverifiedNoAudio leaves out every audio parameter, nothing else", () => {
    const base = parts(urls().hls(source(2), null, null, caps(), false)).query;
    const quiet = parts(
      urls().hls(source(2), null, null, caps(), false, {
        unverifiedNoAudio: true,
      }),
    ).query;
    const m = asMap(quiet);
    for (const name of [
      "AudioCodec",
      "AudioBitrate",
      "MaxAudioChannels",
      "TranscodingMaxAudioChannels",
      "AudioStreamIndex",
    ]) {
      expect(m.has(name)).toBe(false);
    }
    expect(m.get("AllowAudioStreamCopy")).toBe("false");
    expect(m.get("VideoCodec")).toBe("h264");
    expect(m.get("SegmentContainer")).toBe("ts");
    // Only audio names differ.
    const audio = /^(Audio|MaxAudio|TranscodingMaxAudio|AllowAudio)/;
    expect(quiet.filter(([k]) => !audio.test(k))).toEqual(
      base.filter(([k]) => !audio.test(k)),
    );
  });

  test("both unverified options together, and no credential either way", () => {
    const text = urls().hls(source(2), null, null, caps(), false, {
      unverifiedFragmentedMp4: true,
      unverifiedNoAudio: true,
    });
    const m = asMap(parts(text).query);
    expect(m.get("SegmentContainer")).toBe("mp4");
    expect(m.has("AudioCodec")).toBe(false);
    expect(text).not.toMatch(/api_key|token|Authorization/i);
  });

  test("forceTranscode stops the video being copied", () => {
    const m = asMap(
      parts(urls().hls(source(), null, null, caps(), true)).query,
    );
    expect(m.get("AllowVideoStreamCopy")).toBe("false");
  });

  test("the audio stream is the asked one, else the source's default, else none", () => {
    const ask = (audio: number | null, def: number | null) =>
      asMap(
        parts(urls().hls(source(def), audio, null, caps(), false)).query,
      ).get("AudioStreamIndex");
    expect(ask(3, 1)).toBe("3");
    expect(ask(null, 1)).toBe("1");
    expect(ask(0, 1)).toBe("0");
    expect(ask(null, null)).toBeUndefined();
  });

  test("a burned-in subtitle sends its index and the encode method", () => {
    const m = asMap(parts(urls().hls(source(), null, 2, caps(), false)).query);
    expect(m.get("SubtitleStreamIndex")).toBe("2");
    expect(m.get("SubtitleMethod")).toBe("Encode");
    const zero = asMap(
      parts(urls().hls(source(), null, 0, caps(), false)).query,
    );
    expect(zero.get("SubtitleStreamIndex")).toBe("0");
  });

  test("with no h264 support, no h264 limits are sent; with no level or profiles, those are left out", () => {
    const none = asMap(
      parts(urls().hls(source(), null, null, caps([]), false)).query,
    );
    for (const k of [
      "MaxWidth",
      "MaxHeight",
      "h264-level",
      "h264-profile",
      "h264-videobitdepth",
    ]) {
      expect(none.has(k)).toBe(false);
    }
    const bare = asMap(
      parts(urls().hls(source(), null, null, caps([h264([], null)]), false))
        .query,
    );
    expect(bare.has("h264-level")).toBe(false);
    expect(bare.has("h264-profile")).toBe(false);
    expect(bare.get("MaxWidth")).toBe("1920");
  });

  test("baseline also lists constrained baseline, written without a space", () => {
    const m = asMap(
      parts(
        urls().hls(
          source(),
          null,
          null,
          caps([h264(["baseline", "main"])]),
          false,
        ),
      ).query,
    );
    expect(m.get("h264-profile")).toBe("baseline,constrainedbaseline,main");
  });

  test("the video bitrate never goes below 1", () => {
    const m = asMap(
      parts(
        urls().hls(source(), null, null, caps(undefined, [], 100_000), false),
      ).query,
    );
    expect(m.get("VideoBitrate")).toBe("1");
    expect(m.get("MaxStreamingBitrate")).toBe("100000");
  });

  test("the transcoded audio lists AAC then the passthrough codecs in order", () => {
    expect(transcodeAudio(caps(undefined, []))).toBe("aac");
    expect(transcodeAudio(caps(undefined, ["eac3", "ac3"]))).toBe(
      "aac,ac3,eac3",
    );
  });

  test("carries no credential, user, device or server-supplied URL, whatever the arguments", () => {
    const text = urls().hls(source(2), 1, 3, caps(), true);
    const names = parts(text).query.map(([k]) => k.toLowerCase());
    for (const banned of [
      "api_key",
      "apikey",
      "token",
      "userid",
      "deviceid",
      "authorization",
      "transcodingurl",
      "path",
    ]) {
      expect(names).not.toContain(banned);
    }
    expect(text).not.toMatch(/@/);
    expect(text.startsWith("https://media.example/")).toBe(true);
  });
});

describe("address", () => {
  test("an address that skipped its factory is refused before it can reach a URL", () => {
    const forged = {
      scheme: "Https",
      host: "evil@x",
      port: 443,
      subpath: "",
      viaFallback: false,
    } as ServerAddress;
    expect(() => new HlsUrls(forged, itemId(ITEM), null)).toThrow();
  });
});

describe("dot segments", () => {
  test("an id that is a dot segment throws without naming it", () => {
    const dot = { value: ".." } as ItemId;
    for (const call of [
      () => urls(address, true, dot).original(mediaSourceId(SOURCE)),
      () => urls(address, true, dot).hls(source(), null, null, caps(), false),
      () => urls().original({ value: ".." } as MediaSourceId),
      () =>
        urls().hls(
          { ...source(), id: { value: "." } as MediaSourceId },
          null,
          null,
          caps(),
          false,
        ),
    ]) {
      expect(call).toThrow(RangeError);
      try {
        call();
      } catch (e) {
        expect(String((e as Error).message)).not.toMatch(/\.\./);
      }
    }
  });

  test("a subtitle with a dot source id is null, not a URL", () => {
    const vtt = stream(4, "SUBTITLE", "srt", "SEPARATE");
    expect(urls().subtitle({ value: ".." } as MediaSourceId, vtt)).toBeNull();
    expect(urls().subtitle({ value: "." } as MediaSourceId, vtt)).toBeNull();
  });
});

describe("subtitle", () => {
  const sid = mediaSourceId(SOURCE);

  test("a separate text subtitle is a WebVTT URL from ids only", () => {
    const text = urls().subtitle(
      sid,
      stream(4, "SUBTITLE", "subrip", "SEPARATE"),
    );
    expect(text).toBe(
      `https://media.example/Videos/${ITEM}/${SOURCE}/Subtitles/4/0/Stream.vtt`,
    );
  });

  test.each([
    ["an embedded text subtitle", stream(4, "SUBTITLE", "srt", "IN_STREAM")],
    ["a burned-in one", stream(4, "SUBTITLE", "srt", "BURNED_IN")],
    ["one with no delivery", stream(4, "SUBTITLE", "srt", null)],
    ["a picture subtitle", stream(4, "SUBTITLE", "pgssub", "SEPARATE")],
    ["one with no codec", stream(4, "SUBTITLE", null, "SEPARATE")],
    ["an audio stream", stream(4, "AUDIO", "srt", "SEPARATE")],
  ])("%s is null", (_name, s) => {
    expect(urls().subtitle(sid, s)).toBeNull();
  });
});
