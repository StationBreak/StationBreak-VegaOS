// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { trackFlags } from "../../model/trackFlags";
import {
  audioCodec,
  bitrate,
  flagWords,
  isEditionName,
  layout,
  resolution,
  toldApart,
  videoCodec,
} from "../trackLabels";

// The Fire reference's own cases (v1.0.0 StreamLabels), on synthetic values.

describe("flagWords", () => {
  it("says commentary, then sound descriptions (SDH), then foreign parts only (forced)", () => {
    expect(flagWords(trackFlags(true, true, true))).toEqual([
      "Commentary",
      "With sound descriptions",
      "Foreign parts only",
    ]);
    expect(flagWords(trackFlags())).toEqual([]);
    // Audio description has no word of its own on the Fire.
    expect(flagWords(trackFlags(false, false, false, true))).toEqual([]);
  });
});

describe("resolution", () => {
  it("is the larger of what the width and the height say: a cropped film keeps its tier", () => {
    expect(resolution(1920, 800)).toBe("1080p");
    expect(resolution(3840, 1600)).toBe("2160p");
    expect(resolution(1280, 534)).toBe("720p");
    expect(resolution(null, 1080)).toBe("1080p");
    expect(resolution(1920, null)).toBe("1080p");
  });

  it("a small or unknown picture says its own height, or nothing", () => {
    expect(resolution(640, 480)).toBe("480p");
    expect(resolution(null, null)).toBeNull();
    expect(resolution(null, 0)).toBeNull();
  });
});

describe("layout, bitrate and codecs", () => {
  it("layouts: named counts, then the count with ch; none for 0, negative or unknown", () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 12].map(layout)).toEqual([
      "1.0",
      "2.0",
      "2.1",
      "4.0",
      "5.0",
      "5.1",
      "6.1",
      "7.1",
      "12ch",
    ]);
    expect([0, -1, null].map(layout)).toEqual([null, null, null]);
  });

  it("bitrate: one decimal under 10 Mbps, whole above; none when unknown", () => {
    expect(bitrate(8_000_000)).toBe("8 Mbps");
    expect(bitrate(8_400_000)).toBe("8.4 Mbps");
    expect(bitrate(12_600_000)).toBe("13 Mbps");
    expect([0, -5, null].map(bitrate)).toEqual([null, null, null]);
  });

  it("codec names: the vocabulary's spelling, else the code in capitals", () => {
    expect(["hevc", "H264", "mpeg2video", "wmv3"].map(videoCodec)).toEqual([
      "HEVC",
      "H.264",
      "MPEG-2",
      "WMV3",
    ]);
    expect(["truehd", "Opus", "eac3", "vorbis", null].map(audioCodec)).toEqual([
      "TrueHD",
      "Opus",
      "EAC3",
      "VORBIS",
      null,
    ]);
  });
});

describe("isEditionName", () => {
  const said = ["1080p", "HEVC"];

  it("an edition is shown", () => {
    expect(isEditionName("Director's Cut", said, [])).toBe(true);
    expect(isEditionName("Extended Edition", said, ["Other"])).toBe(true);
  });

  it("not when it repeats the picture or a title, or has no letters or digits", () => {
    expect(isEditionName("1080p HEVC", said, [])).toBe(false);
    expect(isEditionName("hevc", said, [])).toBe(false);
    expect(isEditionName("The  Movie!", said, ["the movie"])).toBe(false);
    expect(isEditionName("---", said, [])).toBe(false);
  });

  it("not when it is a file name", () => {
    for (const file of [
      "My_Movie",
      "Movie [Remux]",
      "Movie.Name.2019.1080p",
      "Movie.mkv",
      "x".repeat(41),
    ]) {
      expect(isEditionName(file, said, [])).toBe(false);
    }
    expect(isEditionName("x".repeat(40), said, [])).toBe(true);
  });
});

describe("toldApart", () => {
  it("leaves unique rows alone and numbers untitled twins from the second", () => {
    expect(toldApart(["a", "b", "a", "a"], [null, null, null, null])).toEqual([
      "a",
      "b",
      "a · 2",
      "a · 3",
    ]);
  });

  it("a title tells twins apart unless it is a bare number, repeats the row, or names a flag", () => {
    const rows = ["English · Text", "English · Text"];
    expect(toldApart(rows, ["Extra", null])).toEqual([
      "English · Text · Extra",
      "English · Text",
    ]);
    for (const dull of ["7", "english", "Forced", "SDH", "  "]) {
      expect(toldApart(rows, [dull, dull])).toEqual([
        "English · Text",
        "English · Text · 2",
      ]);
    }
  });

  it("titles that still collide take their place too; a single row never takes a title", () => {
    expect(toldApart(["a", "a"], ["Same", "Same"])).toEqual([
      "a · Same",
      "a · Same · 2",
    ]);
    expect(toldApart(["a"], ["Extra"])).toEqual(["a"]);
  });
});
