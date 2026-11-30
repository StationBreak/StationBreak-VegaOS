// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { decodePlaybackInfo } from "../playbackWire";

const SRC = "fedcba9876543210fedcba9876543210";
const NOT_JELLYFIN = {
  kind: "failure",
  error: { kind: "NotJellyfin", causes: [] },
};

type Obj = Record<string, unknown>;
const source = (over: Obj = {}): Obj => ({ Id: SRC, ...over });
const answer = (sources: Obj[], extra: Obj = {}): string =>
  JSON.stringify({ MediaSources: sources, ...extra });

function decode(text: string) {
  const r = decodePlaybackInfo(text);
  if (r.kind !== "ok") throw new Error("expected ok");
  return r.value;
}

describe("sources", () => {
  test("decodes the fields, with the Kotlin's defaults", () => {
    const [s] = decode(answer([source()])).sources;
    expect(s.id.value).toBe(SRC);
    expect(s.name).toBeNull();
    expect(s.container).toBeNull();
    expect(s.runtime).toBeNull();
    expect(s.supportsDirectPlay).toBe(false);
    expect(s.supportsDirectStream).toBe(false);
    expect(s.supportsTranscoding).toBe(false);
    expect(s.streams).toEqual([]);
    expect(s.defaultAudioIndex).toBeNull();
    expect(s.defaultSubtitleIndex).toBeNull();
    expect(s.bitrate).toBeNull();
    expect([...s.transcodeReasons]).toEqual([]);
  });

  test("reads every field the model keeps", () => {
    const [s] = decode(
      answer([
        source({
          Name: "n",
          Container: "mkv",
          RunTimeTicks: 36_000_000_000,
          SupportsDirectPlay: true,
          SupportsDirectStream: true,
          SupportsTranscoding: true,
          Bitrate: 8_000_000,
          DefaultAudioStreamIndex: 1,
          DefaultSubtitleStreamIndex: 0,
        }),
      ]),
    ).sources;
    expect(s.name).toBe("n");
    expect(s.container).toBe("mkv");
    expect(s.runtime).toBe(3_600_000n);
    expect(
      s.supportsDirectPlay && s.supportsDirectStream && s.supportsTranscoding,
    ).toBe(true);
    expect(s.bitrate).toBe(8_000_000);
    expect(s.defaultAudioIndex).toBe(1);
    expect(s.defaultSubtitleIndex).toBe(0);
  });

  test("a bitrate is clamped to 0 .. 2^31 - 1, and a runtime past 2^53 or not positive is none", () => {
    const at = (over: Obj) => decode(answer([source(over)])).sources[0];
    expect(at({ Bitrate: -5 }).bitrate).toBe(0);
    expect(at({ Bitrate: 2 ** 40 }).bitrate).toBe(2 ** 31 - 1);
    expect(at({ Bitrate: 0 }).bitrate).toBe(0);
    expect(at({ RunTimeTicks: 0 }).runtime).toBeNull();
    expect(at({ RunTimeTicks: -1 }).runtime).toBeNull();
    expect(at({ RunTimeTicks: 2 ** 60 }).runtime).toBeNull();
  });

  test("an absent MediaSources or a null one is empty", () => {
    expect(decode("{}").sources).toEqual([]);
    expect(decode('{"MediaSources":null}').sources).toEqual([]);
  });

  test.each([
    ["not JSON", "{"],
    ["an array root", "[]"],
    ["MediaSources that is not an array", '{"MediaSources":{}}'],
    ["a source that is not an object", answer([5 as unknown as Obj])],
    ["a source with no Id", answer([{ Name: "x" }])],
    ["a numeric Id", answer([{ Id: 5 }])],
    ["a blank Id", answer([{ Id: "  " }])],
    ["an Id with a bad character", answer([{ Id: "a/b" }])],
    ["a numeric Name", answer([source({ Name: 1 })])],
    ["a numeric Container", answer([source({ Container: 1 })])],
    ["string RunTimeTicks", answer([source({ RunTimeTicks: "1" })])],
    ["fractional RunTimeTicks", answer([source({ RunTimeTicks: 1.5 })])],
    ["null SupportsDirectPlay", answer([source({ SupportsDirectPlay: null })])],
    [
      "string SupportsDirectStream",
      answer([source({ SupportsDirectStream: "true" })]),
    ],
    [
      "numeric SupportsTranscoding",
      answer([source({ SupportsTranscoding: 1 })]),
    ],
    ["fractional Bitrate", answer([source({ Bitrate: 1.5 })])],
    ["string Bitrate", answer([source({ Bitrate: "5" })])],
    [
      "out-of-range audio index",
      answer([source({ DefaultAudioStreamIndex: 2 ** 31 })]),
    ],
    [
      "string subtitle index",
      answer([source({ DefaultSubtitleStreamIndex: "1" })]),
    ],
    [
      "MediaStreams that is not an array",
      answer([source({ MediaStreams: 3 })]),
    ],
    ["a string ErrorCode of the wrong type", answer([], { ErrorCode: 5 })],
    ["a numeric PlaySessionId", answer([], { PlaySessionId: 5 })],
  ])("%s fails the whole answer as NotJellyfin", (_name, text) => {
    expect(decodePlaybackInfo(text)).toEqual(NOT_JELLYFIN);
  });

  test("one bad source fails the answer even after good ones", () => {
    expect(decodePlaybackInfo(answer([source(), source({ Name: 1 })]))).toEqual(
      NOT_JELLYFIN,
    );
  });

  test("no server text reaches the error", () => {
    const r = decodePlaybackInfo(
      answer([source({ Name: 5, Container: "leaky-text" })]),
    );
    expect(JSON.stringify(r)).not.toContain("leaky");
  });
});

describe("session and error code", () => {
  test("a session is kept; a blank one, an absent one and a null one are none", () => {
    expect(
      decode(answer([], { PlaySessionId: "play-1" })).playSessionId?.value,
    ).toBe("play-1");
    for (const none of ["", "   ", "\t\n", " "]) {
      expect(
        decode(answer([], { PlaySessionId: none })).playSessionId,
      ).toBeNull();
    }
    expect(decode(answer([])).playSessionId).toBeNull();
    expect(
      decode(answer([], { PlaySessionId: null })).playSessionId,
    ).toBeNull();
  });

  test("a session the model refuses fails the answer", () => {
    expect(decodePlaybackInfo(answer([], { PlaySessionId: "a b" }))).toEqual(
      NOT_JELLYFIN,
    );
  });

  test("the error code is passed on as sent, or null", () => {
    expect(
      decode(answer([], { ErrorCode: "NoCompatibleStream" })).errorCode,
    ).toBe("NoCompatibleStream");
    expect(decode(answer([], { ErrorCode: null })).errorCode).toBeNull();
    expect(decode(answer([])).errorCode).toBeNull();
  });
});

describe("transcode reasons", () => {
  const reasons = (value: unknown) => [
    ...decode(answer([source({ TranscodeReasons: value })])).sources[0]
      .transcodeReasons,
  ];

  test("an array gives its strings, a string is split and trimmed, anything else is empty", () => {
    expect(
      reasons(["VideoCodecNotSupported", "AudioCodecNotSupported", 5, null]),
    ).toEqual(["VideoCodecNotSupported", "AudioCodecNotSupported"]);
    expect(reasons(" A , B,,C ,")).toEqual(["A", "B", "C"]);
    expect(reasons("")).toEqual([]);
    expect(reasons(5)).toEqual([]);
    expect(reasons({ a: 1 })).toEqual([]);
    expect(reasons(null)).toEqual([]);
    expect(reasons(["A", "A"])).toEqual(["A"]);
  });
});

describe("streams", () => {
  const streams = (list: Obj[]) =>
    decode(answer([source({ MediaStreams: list })])).sources[0].streams;

  test("keeps video, audio and subtitle tracks, drops the others, and counts positions per kind in the server's order", () => {
    const out = streams([
      { Index: 0, Type: "Video", Codec: "H264" },
      { Index: 1, Type: "Audio", Codec: "AAC" },
      { Index: 2, Type: "EmbeddedImage" },
      { Index: 3, Type: "Audio", Codec: "ac3" },
      { Index: 4, Type: "Subtitle", Codec: "srt", IsExternal: true },
      { Index: 5, Type: "Subtitle", Codec: "srt" },
      { Index: 6, Type: "Data" },
    ]);
    expect(out.map((s) => [s.index, s.kind, s.positionInKind])).toEqual([
      [0, "VIDEO", 0],
      [1, "AUDIO", 0],
      [3, "AUDIO", 1],
      [4, "SUBTITLE", null],
      [5, "SUBTITLE", 0],
    ]);
    expect(out[0].codec).toBe("h264");
    expect(out[1].codec).toBe("aac");
  });

  test("only an external SUBTITLE has no position: an external audio track still counts in its kind", () => {
    const out = streams([
      { Index: 0, Type: "Audio", IsExternal: true },
      { Index: 1, Type: "Audio" },
    ]);
    expect(out.map((s) => [s.index, s.isExternal, s.positionInKind])).toEqual([
      [0, true, 0],
      [1, false, 1],
    ]);
  });

  test("a track with no Index is dropped but still holds its place in the count", () => {
    const out = streams([
      { Type: "Audio", Codec: "aac" },
      { Index: 2, Type: "Audio", Codec: "aac" },
      { Index: null, Type: "Audio" },
      { Index: 4, Type: "Audio" },
    ]);
    expect(out.map((s) => [s.index, s.positionInKind])).toEqual([
      [2, 1],
      [4, 3],
    ]);
  });

  test("an absent Type is dropped; a wrong-typed or null Type fails the answer", () => {
    expect(streams([{ Index: 0 }])).toEqual([]);
    for (const bad of [
      { Index: 0, Type: null },
      { Index: 0, Type: 5 },
    ]) {
      expect(
        decodePlaybackInfo(answer([source({ MediaStreams: [bad] })])),
      ).toEqual(NOT_JELLYFIN);
    }
  });

  test("a type named __proto__ is an ordinary unknown type", () => {
    expect(
      streams([
        { Index: 0, Type: "__proto__" },
        { Index: 1, Type: "constructor" },
      ]),
    ).toEqual([]);
  });

  test("subtitle delivery: Embed, External, Hls, Encode, and anything else (a missing method, Drop) is NONE", () => {
    const out = streams(
      [
        "Embed",
        "External",
        "Hls",
        "Encode",
        "Drop",
        "embed",
        null,
        undefined,
      ].map((m, i) => ({
        Index: i,
        Type: "Subtitle",
        Codec: "srt",
        DeliveryMethod: m,
      })),
    );
    expect(out.map((s) => s.delivery)).toEqual([
      "IN_STREAM",
      "SEPARATE",
      "SEPARATE",
      "BURNED_IN",
      "NONE",
      "NONE",
      "NONE",
      "NONE",
    ]);
  });

  test("delivery and video facts belong to their kind only", () => {
    const [v, a, s] = streams([
      {
        Index: 0,
        Type: "Video",
        Codec: "hevc",
        Profile: "Main 10",
        Level: 153,
        BitDepth: 10,
        DeliveryMethod: "Embed",
      },
      {
        Index: 1,
        Type: "Audio",
        Codec: "aac",
        Profile: "LC",
        Level: 1,
        BitDepth: 16,
        DeliveryMethod: "Embed",
        Channels: 6,
      },
      {
        Index: 2,
        Type: "Subtitle",
        Codec: "srt",
        Profile: "x",
        Level: 1,
        DeliveryMethod: "Embed",
      },
    ]);
    expect([v.videoProfile, v.videoLevel, v.bitDepth, v.delivery]).toEqual([
      "main 10",
      153,
      10,
      null,
    ]);
    expect([
      a.videoProfile,
      a.videoLevel,
      a.bitDepth,
      a.delivery,
      a.channels,
    ]).toEqual([null, null, null, null, 6]);
    expect([s.videoProfile, s.videoLevel, s.bitDepth, s.delivery]).toEqual([
      null,
      null,
      null,
      "IN_STREAM",
    ]);
  });

  test("Level and BitDepth are lenient: only a whole number in 32 bits is a fact, and nothing here fails the answer", () => {
    const facts = (level: unknown, bitDepth: unknown) => {
      const [v] = streams([
        { Index: 0, Type: "Video", Level: level, BitDepth: bitDepth },
      ]);
      return [v.videoLevel, v.bitDepth];
    };
    expect(facts(41, 8)).toEqual([41, 8]);
    expect(facts("41", "8")).toEqual([null, null]);
    expect(facts(4.1, 8.5)).toEqual([null, null]);
    expect(facts(2 ** 31, -(2 ** 31) - 1)).toEqual([null, null]);
    expect(facts(-(2 ** 31), 2 ** 31 - 1)).toEqual([-(2 ** 31), 2 ** 31 - 1]);
    expect(facts(null, true)).toEqual([null, null]);
    expect(facts([1], { a: 1 })).toEqual([null, null]);
  });

  test("IsInterlaced is a strict fact: only a JSON true or false; absent or anything else is unknown (null), never interlaced, and never fails the answer", () => {
    const flag = (value: unknown, present = true) => {
      const stream: Obj = { Index: 0, Type: "Video" };
      if (present) stream.IsInterlaced = value;
      return streams([stream])[0].isInterlaced;
    };
    expect(flag(true)).toBe(true);
    expect(flag(false)).toBe(false);
    expect(flag(undefined, false)).toBeNull();
    expect(flag(null)).toBeNull();
    for (const odd of [
      "true",
      "false",
      1,
      0,
      "yes",
      [true],
      { a: true },
      2.5,
    ]) {
      expect(flag(odd)).toBeNull();
    }
  });

  test("IsInterlaced belongs to the video track only", () => {
    const out = streams([
      { Index: 0, Type: "Video", IsInterlaced: true },
      { Index: 1, Type: "Audio", IsInterlaced: true },
      { Index: 2, Type: "Subtitle", IsInterlaced: true },
    ]);
    expect(out.map((t) => t.isInterlaced)).toEqual([true, null, null]);
  });

  test("the other fields are read, and an absent flag is false", () => {
    const [s] = streams([
      {
        Index: 0,
        Type: "Audio",
        Codec: "AC3",
        Language: "eng",
        Channels: 6,
        Width: 1,
        Height: 2,
        IsDefault: true,
        IsForced: true,
      },
    ]);
    expect([
      s.codec,
      s.language,
      s.channels,
      s.width,
      s.height,
      s.isExternal,
      s.isDefault,
      s.isForced,
    ]).toEqual(["ac3", "eng", 6, 1, 2, false, true, true]);
  });

  test("a track's titles and hearing-impaired flag are read, and are absent as null and false", () => {
    const [named, plain] = streams([
      {
        Index: 0,
        Type: "Subtitle",
        Title: "Synthetic SDH",
        DisplayTitle: "English - SDH - SUBRIP",
        IsHearingImpaired: true,
      },
      { Index: 1, Type: "Audio" },
    ]);
    expect([named.title, named.displayTitle, named.isHearingImpaired]).toEqual([
      "Synthetic SDH",
      "English - SDH - SUBRIP",
      true,
    ]);
    const [hostile] = streams([
      {
        Index: 0,
        Type: "Audio",
        Title: "Commentary\u202e hsilgnE",
        DisplayTitle: "y".repeat(5000),
      },
    ]);
    // Cleaned and capped as server text (serverText.trackTitle), never kept raw.
    expect(hostile.title).toBe("Commentary hsilgnE");
    expect(hostile.displayTitle?.length).toBe(128);
    expect([plain.title, plain.displayTitle, plain.isHearingImpaired]).toEqual([
      null,
      null,
      false,
    ]);
  });

  test.each([
    ["a track that is not an object", [5]],
    ["a numeric Codec", [{ Index: 0, Type: "Audio", Codec: 1 }]],
    ["a numeric Language", [{ Index: 0, Type: "Audio", Language: 1 }]],
    [
      "a numeric DeliveryMethod",
      [{ Index: 0, Type: "Subtitle", DeliveryMethod: 1 }],
    ],
    ["a numeric Profile", [{ Index: 0, Type: "Video", Profile: 1 }]],
    ["a string Index", [{ Index: "0", Type: "Audio" }]],
    ["a fractional Index", [{ Index: 0.5, Type: "Audio" }]],
    [
      "an out-of-range Channels",
      [{ Index: 0, Type: "Audio", Channels: 2 ** 31 }],
    ],
    ["a string Width", [{ Index: 0, Type: "Video", Width: "1" }]],
    ["a string Height", [{ Index: 0, Type: "Video", Height: "1" }]],
    ["a null IsExternal", [{ Index: 0, Type: "Subtitle", IsExternal: null }]],
    ["a numeric IsDefault", [{ Index: 0, Type: "Audio", IsDefault: 1 }]],
    ["a string IsForced", [{ Index: 0, Type: "Audio", IsForced: "no" }]],
    ["a numeric Title", [{ Index: 0, Type: "Audio", Title: 1 }]],
    ["a numeric DisplayTitle", [{ Index: 0, Type: "Audio", DisplayTitle: 1 }]],
    [
      "a null IsHearingImpaired",
      [{ Index: 0, Type: "Subtitle", IsHearingImpaired: null }],
    ],
    ["a bad field on a dropped track", [{ Type: "Data", Codec: 1 }]],
    ["a bad field on a track with no Index", [{ Type: "Audio", Width: "x" }]],
  ])("%s fails the whole answer as NotJellyfin", (_name, list) => {
    expect(
      decodePlaybackInfo(answer([source({ MediaStreams: list })])),
    ).toEqual(NOT_JELLYFIN);
  });
});
