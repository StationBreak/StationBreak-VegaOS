// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { Codecs } from "../codecs";
import {
  deviceCapabilities,
  videoCodecSupport,
  type DeviceCapabilities,
  type VideoCodecSupport,
} from "../deviceCapabilities";
import { mediaStreamInfo } from "../playback";

function caps(
  options: {
    containers?: ReadonlySet<string>;
    video?: readonly VideoCodecSupport[];
    decoders?: ReadonlySet<string>;
    passthrough?: ReadonlySet<string>;
  } = {},
): DeviceCapabilities {
  return deviceCapabilities(
    options.containers ?? new Set([Codecs.MP4]),
    options.video ?? [],
    options.decoders ?? new Set([Codecs.AAC]),
    options.passthrough ?? new Set<string>(),
    2,
  );
}

function h264(...profiles: string[]): VideoCodecSupport {
  return videoCodecSupport(
    Codecs.H264,
    new Set(profiles),
    41,
    1920,
    1080,
    8,
    new Set<string>(),
  );
}

describe("CodecVocabularyTest", () => {
  test("knownNamesAreAccepted", () => {
    const built = caps({
      containers: new Set(["mp4", "mkv", "ts"]),
      video: [h264("baseline", "constrained baseline", "main", "high")],
      decoders: new Set(["aac", "mp3", "ac3"]),
      passthrough: new Set(["ac3", "eac3", "dts", "truehd"]),
    });
    expect(built.containers).toEqual(new Set(["mp4", "mkv", "ts"]));
  });

  test("mpegtsIsAKnownContainer", () => {
    expect(
      caps({ containers: new Set([Codecs.MPEGTS, Codecs.TS]) }).containers,
    ).toEqual(new Set(["mpegts", "ts"]));
  });

  test("anUnknownContainerIsRejected", () => {
    const failures: string[] = [];
    for (const container of ["MP4", "matroska"]) {
      try {
        caps({ containers: new Set([container]) });
        failures.push(`accepted the container ${container}`);
      } catch {
        // expected: the vocabulary rejects it
      }
    }
    expect(failures).toEqual([]);
  });

  test("anUnknownVideoCodecIsRejected", () => {
    const failures: string[] = [];
    for (const codec of ["H264", "avc"]) {
      try {
        videoCodecSupport(
          codec,
          new Set<string>(),
          null,
          1,
          1,
          8,
          new Set<string>(),
        );
        failures.push(`accepted the video codec ${codec}`);
      } catch {
        // expected: the vocabulary rejects it
      }
    }
    expect(failures).toEqual([]);
  });

  test("anUnknownAudioDecoderIsRejected", () => {
    const failures: string[] = [];
    for (const decoder of ["AAC", "mp4a"]) {
      try {
        caps({ decoders: new Set([decoder]) });
        failures.push(`accepted the audio decoder ${decoder}`);
      } catch {
        // expected: the vocabulary rejects it
      }
    }
    expect(failures).toEqual([]);
  });

  test("passthroughIsOnlyTheFourSinkFormats", () => {
    const failures: string[] = [];
    for (const codec of ["aac", "DTS"]) {
      try {
        caps({ passthrough: new Set([codec]) });
        failures.push(`accepted the passthrough codec ${codec}`);
      } catch {
        // expected: the vocabulary rejects it
      }
    }
    expect(failures).toEqual([]);
  });

  test("anUnknownH264ProfileIsRejected", () => {
    const failures: string[] = [];
    for (const profile of ["Baseline", "constrainedbaseline"]) {
      try {
        h264(profile);
        failures.push(`accepted the h264 profile ${profile}`);
      } catch {
        // expected: the vocabulary rejects it
      }
    }
    expect(failures).toEqual([]);
  });

  test("streamsOfUnknownCodecsStillBuild", () => {
    const stream = mediaStreamInfo(
      1,
      "AUDIO",
      "someNewCodec",
      null,
      null,
      null,
      null,
      false,
      false,
      false,
      null,
    );
    expect(stream.codec).toBe("someNewCodec");
  });

  test("normalizeFoldsCaseAndSpace", () => {
    expect(Codecs.normalize(" PGSSUB ")).toBe("pgssub");
    expect(Codecs.normalize(null)).toBeNull();
  });

  test("subtitleFormatsAreTextOrPicture", () => {
    expect(Codecs.isTextSubtitle("SubRip")).toBe(true);
    expect(Codecs.isImageSubtitle("PGSSUB")).toBe(true);
    expect(Codecs.isTextSubtitle("pgs")).toBe(false);
    expect(Codecs.isTextSubtitle(null)).toBe(false);
    expect(Codecs.isImageSubtitle("srt")).toBe(false);
    const both = [...Codecs.TEXT_SUBTITLES].filter((format) =>
      Codecs.IMAGE_SUBTITLES.has(format),
    );
    expect(both).toEqual([]);
  });
});
