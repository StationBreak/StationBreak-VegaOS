// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { mediaSourceId } from "../../model/ids";
import {
  mediaSource,
  mediaStreamInfo,
  type MediaSource,
  type MediaStreamInfo,
} from "../../model/playback";
import { trackPickers, type PlayingTracks } from "../trackPickers";

// Synthetic streams and sources only: languages are codes, titles are made-up words.

const video = (index: number, codec: string, height: number | null) =>
  mediaStreamInfo(
    index,
    "VIDEO",
    codec,
    null,
    null,
    height === null ? null : Math.round((height * 16) / 9),
    height,
    false,
    true,
    false,
    null,
  );

const audio = (
  index: number,
  language: string | null,
  opts: {
    codec?: string;
    channels?: number | null;
    title?: string | null;
    isDefault?: boolean;
  } = {},
): MediaStreamInfo =>
  mediaStreamInfo(
    index,
    "AUDIO",
    opts.codec ?? "ac3",
    language,
    opts.channels === undefined ? 6 : opts.channels,
    null,
    null,
    false,
    opts.isDefault ?? false,
    false,
    null,
    null,
    null,
    null,
    null,
    opts.title ?? null,
  );

const subtitle = (
  index: number,
  language: string | null,
  opts: {
    codec?: string;
    title?: string | null;
    forced?: boolean;
    hearingImpaired?: boolean;
  } = {},
): MediaStreamInfo =>
  mediaStreamInfo(
    index,
    "SUBTITLE",
    opts.codec ?? "subrip",
    language,
    null,
    null,
    null,
    true,
    false,
    opts.forced ?? false,
    "SEPARATE",
    null,
    null,
    null,
    null,
    opts.title ?? null,
    null,
    opts.hearingImpaired ?? false,
  );

const source = (
  id: string,
  streams: MediaStreamInfo[],
  name: string | null = null,
): MediaSource =>
  mediaSource(
    mediaSourceId(id),
    name,
    "mkv",
    null,
    false,
    false,
    true,
    streams,
    null,
    null,
  );

const MOVIE = source("src00001", [
  video(0, "hevc", 1080),
  audio(1, "eng", { channels: 6, isDefault: true }),
  audio(2, "spa", { channels: 2, codec: "aac" }),
  audio(3, "eng", { title: "Director commentary", channels: 2, codec: "aac" }),
  subtitle(4, "eng"),
  subtitle(5, "spa", { hearingImpaired: true }),
  subtitle(6, "eng", { codec: "pgssub" }),
  subtitle(7, "fre", { forced: true }),
]);

const playing = (over: Partial<PlayingTracks> = {}): PlayingTracks => ({
  sources: [MOVIE],
  sourceId: MOVIE.id,
  audioIndex: 1,
  subtitle: { kind: "off" },
  transcoding: true,
  ...over,
});

describe("the Audio picker", () => {
  const rows = trackPickers(playing()).audio.rows;

  it("lists every audio track of the playing version, with language, flags, layout and codec", () => {
    expect(rows.map((r) => r.label)).toEqual([
      "English · 5.1 · AC3",
      "Spanish · 2.0 · AAC",
      "English · Commentary · 2.0 · AAC",
    ]);
  });

  it("marks the track that plays as current, and puts the focus on it", () => {
    expect(rows.map((r) => r.current)).toEqual([true, false, false]);
    const other = trackPickers(playing({ audioIndex: 2 })).audio;
    expect(other.focusRow).toBe(1);
    expect(trackPickers(playing()).audio.focusRow).toBe(0);
  });

  it("when the app named no track, the server's default audio is the one that plays; with neither, nothing is known", () => {
    const named = mediaSource(
      mediaSourceId("src00010"),
      null,
      "mkv",
      null,
      false,
      false,
      true,
      [video(0, "h264", 720), audio(1, "eng"), audio(2, "spa")],
      2,
      null,
    );
    const picked = trackPickers(
      playing({ sources: [named], sourceId: named.id, audioIndex: null }),
    ).audio;
    expect(picked.rows[picked.focusRow].label).toBe("Spanish · 5.1 · AC3");
    expect(picked.rows.map((r) => r.current)).toEqual([false, true]);

    // No default and no index: the chip does not claim a language it does not know, and no row is current.
    const unknown = trackPickers(playing({ audioIndex: null })).audio;
    expect(unknown.chip.value).toEqual({ kind: "unknown" });
    expect(unknown.rows.some((r) => r.current)).toBe(false);
    expect(unknown.focusRow).toBe(0);
  });

  it("each row carries the choice the app acts on: the stream's own index and its language", () => {
    expect(rows[1].choice).toEqual({
      kind: "audio",
      sourceId: MOVIE.id,
      index: 2,
      language: "es",
    });
  });

  it("the chip says the audio in use, and is a button only when there is a choice", () => {
    const chip = trackPickers(playing()).audio.chip;
    expect(chip).toEqual({
      label: "Audio",
      value: { kind: "text", text: "English 5.1" },
      focusable: true,
    });
    const single = source("src00002", [video(0, "h264", 720), audio(1, "eng")]);
    const one = trackPickers(
      playing({ sources: [single], sourceId: single.id, audioIndex: 1 }),
    ).audio.chip;
    expect(one.focusable).toBe(false);
  });

  it("a track with no language is Unknown; a code it does not know is shown as the code", () => {
    const odd = source("src00003", [
      audio(1, null),
      audio(2, "tlh"),
      audio(3, "und"),
    ]);
    const labels = trackPickers(
      playing({ sources: [odd], sourceId: odd.id, audioIndex: 1 }),
    ).audio.rows.map((r) => r.label);
    expect(labels).toEqual([
      "Unknown · 5.1 · AC3",
      "TLH · 5.1 · AC3",
      "Unknown · 5.1 · AC3 · 2",
    ]);
  });

  it("layout words: 1.0, 2.0, 2.1, 4.0, 5.0, 5.1, 6.1, 7.1, the channel count otherwise; none when unknown", () => {
    const layouts = source("src00004", [
      audio(1, "eng", { channels: 1 }),
      audio(2, "eng", { channels: 2 }),
      audio(3, "eng", { channels: 6 }),
      audio(4, "eng", { channels: 8 }),
      audio(5, "eng", { channels: 3 }),
      audio(6, "eng", { channels: 9 }),
      audio(7, "eng", { channels: null }),
    ]);
    const labels = trackPickers(
      playing({ sources: [layouts], sourceId: layouts.id, audioIndex: 1 }),
    ).audio.rows.map((r) => r.label);
    expect(labels).toEqual([
      "English · 1.0 · AC3",
      "English · 2.0 · AC3",
      "English · 5.1 · AC3",
      "English · 7.1 · AC3",
      "English · 2.1 · AC3",
      "English · 9ch · AC3",
      "English · AC3",
    ]);
  });

  it("the server's own title is read for flags but never shown", () => {
    const labels = rows.map((r) => r.label).join("|");
    expect(labels).not.toContain("Director");
  });
});

describe("the Subtitles picker", () => {
  const pickers = trackPickers(playing());
  const rows = pickers.subtitles.rows;

  it("Off first, then every subtitle track, then Server default last", () => {
    expect(rows.map((r) => r.label)).toEqual([
      "Off",
      "English · Text",
      "Spanish · With sound descriptions · Text",
      "English · Picture",
      "French · Foreign parts only · Text",
      "Server default",
    ]);
  });

  it("the row that plays is current (Off when nothing shows); Server default is an action, never current", () => {
    expect(rows.map((r) => r.current)).toEqual([
      true,
      false,
      false,
      false,
      false,
      false,
    ]);
    const shown = trackPickers(
      playing({ subtitle: { kind: "track", index: 5 } }),
    ).subtitles;
    expect(shown.rows.map((r) => r.current)).toEqual([
      false,
      false,
      true,
      false,
      false,
      false,
    ]);
    expect(shown.focusRow).toBe(2);
  });

  it("each row carries its choice: a track with its language and SDH flag and whether it is text; Off; Server default", () => {
    expect(rows[2].choice).toEqual({
      kind: "subtitle",
      sourceId: MOVIE.id,
      index: 5,
      language: "es",
      hearingImpaired: true,
      text: true,
    });
    expect(rows[3].choice).toEqual({
      kind: "subtitle",
      sourceId: MOVIE.id,
      index: 6,
      language: "en",
      hearingImpaired: false,
      text: false,
    });
    expect(rows[0].choice).toEqual({ kind: "subtitleOff" });
    expect(rows[5].choice).toEqual({ kind: "subtitleServerDefault" });
  });

  it("the chip says Off, or the language of the track that shows (not its flags); it is a button only when there are tracks", () => {
    expect(pickers.subtitles.chip).toEqual({
      label: "Subtitles",
      value: { kind: "off" },
      focusable: true,
    });
    const shown = trackPickers(
      playing({ subtitle: { kind: "track", index: 5 } }),
    ).subtitles.chip;
    expect(shown.value).toEqual({ kind: "text", text: "Spanish" });
    const none = source("src00005", [video(0, "h264", 720), audio(1, "eng")]);
    const empty = trackPickers(
      playing({ sources: [none], sourceId: none.id, audioIndex: 1 }),
    ).subtitles;
    expect(empty.chip).toEqual({
      label: "Subtitles",
      value: { kind: "none" },
      focusable: false,
    });
    expect(empty.rows).toEqual([]);
  });

  it("a track index that is not in the playing version is unknown, not Off: what shows is not known", () => {
    const bad = trackPickers(
      playing({ subtitle: { kind: "track", index: 99 } }),
    ).subtitles;
    expect(bad.chip.value).toEqual({ kind: "unknown" });
    expect(bad.rows.some((r) => r.current)).toBe(false);
  });
});

describe("subtitle forms and flags", () => {
  it("a form that is neither text nor picture says nothing of it; flags come after the language in the Fire's order", () => {
    const odd = source("src00050", [
      video(0, "h264", 720),
      audio(1, "eng"),
      subtitle(2, "eng", { codec: "unknowncodec" }),
      subtitle(3, "fre", { forced: true, hearingImpaired: true }),
    ]);
    const rows = trackPickers(
      playing({ sources: [odd], sourceId: odd.id, audioIndex: 1 }),
    ).subtitles.rows.map((r) => r.label);
    expect(rows.slice(1, 3)).toEqual([
      "English",
      "French · With sound descriptions · Foreign parts only · Text",
    ]);
  });
});

describe("the Version picker", () => {
  const second = source(
    "src00002",
    [video(0, "h264", 720), audio(1, "eng")],
    "Theatrical cut",
  );
  const third = source("src00003", [video(0, "hevc", null), audio(1, "eng")]);
  const both = playing({
    sources: [MOVIE, second, third],
    sourceId: second.id,
  });
  const version = trackPickers(both).version;

  it("lists every version: resolution, codec and the edition name; a missing resolution or name is left out", () => {
    expect(version.rows.map((r) => r.label)).toEqual([
      "1080p · HEVC",
      "720p · H.264 · Theatrical cut",
      "HEVC",
    ]);
  });

  it("marks the playing version, focuses it, and carries the source id as the choice", () => {
    expect(version.rows.map((r) => r.current)).toEqual([false, true, false]);
    expect(version.focusRow).toBe(1);
    expect(version.rows[0].choice).toEqual({
      kind: "version",
      sourceId: MOVIE.id,
    });
  });

  it("the chip says the picture; a button only with more than one version; the route is a flag, not text", () => {
    const all = trackPickers(both);
    expect(all.version.chip).toEqual({
      label: "Version",
      value: { kind: "text", text: "720p · H.264 · Theatrical cut" },
      focusable: true,
    });
    expect(all.transcoding).toBe(true);
    expect(trackPickers({ ...both, transcoding: false }).transcoding).toBe(
      false,
    );
    expect(trackPickers(playing()).version.chip.focusable).toBe(false);
  });

  it("with an empty version name and no picture, a row still has a label", () => {
    const blank = source("src00006", [audio(1, "eng")], "   ");
    const labels = trackPickers(
      playing({ sources: [blank, MOVIE], sourceId: blank.id, audioIndex: 1 }),
    ).version.rows.map((r) => r.label);
    expect(labels[0]).toBe("Unknown");
  });

  it("the edition name is library text: control characters are dropped; one over 40 characters is a file name, not shown", () => {
    const named = source(
      "src00007",
      [video(0, "h264", 1080), audio(1, "eng")],
      "Dir\u0007ector\u202E's Cut",
    );
    const long = source(
      "src00008",
      [video(0, "h264", 1080), audio(1, "eng")],
      `Cut ${"x".repeat(200)}`,
    );
    const labels = trackPickers(
      playing({ sources: [named, long], sourceId: named.id, audioIndex: 1 }),
    ).version.rows.map((r) => r.label);
    expect(labels[0]).toBe("1080p · H.264 · Dir ector 's Cut");
    expect(labels[1]).toBe("1080p · H.264");
  });

  it("a name that repeats the programme's title is not shown", () => {
    const same = source(
      "src00009",
      [video(0, "h264", 1080), audio(1, "eng")],
      "The Movie",
    );
    const label = trackPickers(
      playing({ sources: [same], sourceId: same.id, titles: ["the movie!"] }),
    ).version.rows[0].label;
    expect(label).toBe("1080p · H.264");
  });
});

describe("version rows told apart", () => {
  it("two versions that read alike take their bitrate, then their place; a unique one is left alone", () => {
    const a = source("src00020", [video(0, "h264", 1080), audio(1, "eng")]);
    const b = source("src00021", [video(0, "h264", 1080), audio(1, "eng")]);
    const c = source("src00022", [video(0, "hevc", 2160), audio(1, "eng")]);
    const labels = trackPickers(
      playing({ sources: [a, b, c], sourceId: b.id, audioIndex: 1 }),
    ).version.rows.map((r) => r.label);
    expect(labels).toEqual([
      "1080p · H.264",
      "1080p · H.264 · 2",
      "2160p · HEVC",
    ]);
  });

  it("twins with a bitrate each say it", () => {
    const rate = (id: string, bps: number) =>
      mediaSource(
        mediaSourceId(id),
        null,
        "mkv",
        null,
        false,
        false,
        true,
        [video(0, "h264", 1080), audio(1, "eng")],
        null,
        null,
        bps,
      );
    const labels = trackPickers(
      playing({
        sources: [rate("src00024", 8_000_000), rate("src00025", 12_400_000)],
        sourceId: mediaSourceId("src00024"),
        audioIndex: 1,
      }),
    ).version.rows.map((r) => r.label);
    expect(labels).toEqual([
      "1080p · H.264 · 8 Mbps",
      "1080p · H.264 · 12 Mbps",
    ]);
  });

  it("audio and subtitle twins take their own title; untitled twins take their place", () => {
    const twins = source("src00023", [
      video(0, "h264", 1080),
      audio(1, "eng", { title: "Original mix" }),
      audio(2, "eng", { title: "Remastered" }),
      subtitle(3, "eng"),
      subtitle(4, "eng"),
      subtitle(5, "eng", { title: "7" }),
      subtitle(6, "spa"),
    ]);
    const all = trackPickers(
      playing({ sources: [twins], sourceId: twins.id, audioIndex: 1 }),
    );
    expect(all.audio.rows.map((r) => r.label)).toEqual([
      "English · 5.1 · AC3 · Original mix",
      "English · 5.1 · AC3 · Remastered",
    ]);
    expect(all.subtitles.rows.map((r) => r.label)).toEqual([
      "Off",
      "English · Text",
      "English · Text · 2",
      "English · Text · 3",
      "Spanish · Text",
      "Server default",
    ]);
    // The chip says the language and layout in use, with no title.
    expect(all.audio.chip.value).toEqual({ kind: "text", text: "English 5.1" });
  });
});

describe("a version that is not in the list", () => {
  it("is not guessed at: every picker reads unknown, with no rows", () => {
    const all = trackPickers(
      playing({ sourceId: mediaSourceId("src99999"), audioIndex: 2 }),
    );
    for (const picker of [all.audio, all.subtitles, all.version]) {
      expect(picker.chip.value).toEqual({ kind: "unknown" });
      expect(picker.chip.focusable).toBe(false);
      expect(picker.rows).toEqual([]);
    }
  });
});

describe("a carried subtitle of serverDefault", () => {
  const withDefault = (defaultIndex: number | null) =>
    mediaSource(
      MOVIE.id,
      null,
      "mkv",
      null,
      false,
      false,
      true,
      MOVIE.streams,
      1,
      defaultIndex,
    );

  it("shows the version's own default subtitle: the picker resolves it, the caller passes the carry result as it is", () => {
    const shown = trackPickers(
      playing({
        sources: [withDefault(5)],
        subtitle: { kind: "serverDefault" },
      }),
    ).subtitles;
    expect(shown.rows[shown.focusRow].label).toBe(
      "Spanish · With sound descriptions · Text",
    );
    expect(shown.chip.value).toEqual({ kind: "text", text: "Spanish" });
  });

  it("is Off when the version has no default subtitle, or its default is not a track of it", () => {
    for (const none of [null, 99]) {
      const off = trackPickers(
        playing({
          sources: [withDefault(none)],
          subtitle: { kind: "serverDefault" },
        }),
      ).subtitles;
      expect(off.chip.value).toEqual({ kind: "off" });
      expect(off.rows[off.focusRow].choice).toEqual({ kind: "subtitleOff" });
    }
  });
});

describe("states the chips word themselves", () => {
  it("an item with no audio stream is none, not unknown", () => {
    const silent = source("src00040", [video(0, "h264", 720)]);
    const all = trackPickers(
      playing({ sources: [silent], sourceId: silent.id, audioIndex: null }),
    );
    expect(all.audio.chip).toEqual({
      label: "Audio",
      value: { kind: "none" },
      focusable: false,
    });
  });

  it("a version with no picture facts and no name reads Unknown", () => {
    const bare = source("src00041", [audio(1, "eng")]);
    const all = trackPickers(
      playing({ sources: [bare], sourceId: bare.id, audioIndex: 1 }),
    );
    expect(all.version.chip.value).toEqual({ kind: "text", text: "Unknown" });
  });
});

describe("interrupting rows", () => {
  it("every row says it needs a re-tune: the app forces a transcode, and a subtitle is a separate file", () => {
    const p = trackPickers(playing({ subtitle: { kind: "off" } }));
    const costs = [p.audio, p.subtitles, p.version].flatMap((picker) =>
      picker.rows.map((r) => r.cost),
    );
    expect(costs.length).toBeGreaterThan(0);
    expect(costs.every((cost) => cost === "retune")).toBe(true);
  });
});

describe("nothing in the model comes from server text beyond what is shown", () => {
  it("a stream's raw title or display title never appears in any label or chip", () => {
    const secret = source("src00008", [
      video(0, "h264", 1080),
      audio(1, "eng", { title: "SECRET-TITLE-A", isDefault: true }),
      audio(2, "spa", { title: "SECRET-TITLE-B" }),
      subtitle(3, "eng", { title: "SECRET-TITLE-C" }),
    ]);
    const all = trackPickers(
      playing({ sources: [secret], sourceId: secret.id, audioIndex: 1 }),
    );
    const text = JSON.stringify(all);
    expect(text).not.toContain("SECRET-TITLE");
  });
});
