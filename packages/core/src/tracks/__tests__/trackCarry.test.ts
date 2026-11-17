// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { itemId, mediaSourceId, serverId, userId } from "../../model/ids";
import { libraryAccount } from "../../model/libraryAccount";
import {
  mediaSource,
  mediaStreamInfo,
  type MediaSource,
  type MediaStreamInfo,
} from "../../model/playback";
import { InMemoryTrackChoiceStore } from "../../testing/inMemoryTrackChoiceStore";
import {
  MAX_VERSIONS,
  SUBTITLES_OFF,
  VersionMemory,
  subtitlesOn,
  trackPreferences,
  type SubtitlePreference,
  type TrackPreferences,
} from "../trackChoiceStore";
import {
  SUBTITLE_OFF,
  SUBTITLE_SERVER_DEFAULT,
  TrackCarry,
  isServerDefault,
  subtitleTrack,
  type CarriedTracks,
} from "../trackCarry";

const audio = (
  index: number,
  language: string | null,
  opts: { default?: boolean; title?: string | null } = {},
): MediaStreamInfo =>
  mediaStreamInfo(
    index,
    "AUDIO",
    "ac3",
    language,
    6,
    null,
    null,
    false,
    opts.default ?? false,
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
    default?: boolean;
    forced?: boolean;
    title?: string | null;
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
    false,
    opts.default ?? false,
    opts.forced ?? false,
    "IN_STREAM",
    null,
    null,
    null,
    null,
    opts.title ?? null,
  );

const sdhTrack = (
  index: number,
  hearingImpairedFlag = false,
  title: string | null = null,
): MediaStreamInfo => ({
  ...subtitle(index, "eng", { title }),
  isHearingImpaired: hearingImpairedFlag,
});

const source = (
  streams: readonly MediaStreamInfo[],
  opts: { defaultSubtitle?: number | null; id?: string } = {},
): MediaSource =>
  mediaSource(
    mediaSourceId(opts.id ?? "src1"),
    null,
    "mkv",
    null,
    true,
    true,
    false,
    streams,
    1,
    opts.defaultSubtitle ?? null,
  );

const sdhPref = subtitlesOn("eng", true);
const plainPref = subtitlesOn("eng");

const prefs = (
  audioLanguage: string | null = null,
  subtitles: SubtitlePreference | null = null,
): TrackPreferences => trackPreferences(audioLanguage, subtitles);

const carry = (choice: SubtitlePreference, src: MediaSource): CarriedTracks =>
  TrackCarry.tracksFor(prefs(null, choice), src);

const account = libraryAccount(serverId("s"), userId("u"));

// The carry-over rules of the design doc (B2.6) and the store's per-item version memory (B2.5).
describe("TrackCarry", () => {
  // --- audio ---

  test("nothing stored means the server's defaults", () => {
    const carried = TrackCarry.tracksFor(
      prefs(),
      source([audio(1, "eng"), audio(2, "spa")]),
    );
    expect(isServerDefault(carried)).toEqual(true);
    expect(carried.audioIndex).toEqual(null);
  });

  test("the carried audio language chooses its track", () => {
    const carried = TrackCarry.tracksFor(
      prefs("es"),
      source([audio(1, "eng", { default: true }), audio(2, "spa")]),
    );
    expect(carried.audioIndex).toEqual(2);
  });

  test("a language is matched whatever spelling the file uses", () => {
    const carried = TrackCarry.tracksFor(
      prefs("de"),
      source([audio(1, "eng"), audio(2, "ger")]),
    );
    expect(carried.audioIndex).toEqual(2);
  });

  test("the default-flagged track of the language wins, else the first", () => {
    const flagged = source([
      audio(1, "eng"),
      audio(3, "eng", { default: true }),
    ]);
    expect(TrackCarry.tracksFor(prefs("eng"), flagged).audioIndex).toEqual(3);
    expect(
      TrackCarry.tracksFor(
        prefs("eng"),
        source([audio(1, "eng"), audio(3, "eng")]),
      ).audioIndex,
    ).toEqual(1);
  });

  test("a commentary track never carries", () => {
    const tracks = source([
      audio(1, "spa"),
      audio(2, "eng", { default: true, title: "Director's Commentary" }),
    ]);
    // only the commentary is English
    expect(TrackCarry.tracksFor(prefs("eng"), tracks).audioIndex).toEqual(null);
    const both = source([
      audio(1, "eng"),
      audio(2, "eng", { default: true, title: "Cast Commentary" }),
    ]);
    // the ordinary track, not the default-flagged commentary
    expect(TrackCarry.tracksFor(prefs("eng"), both).audioIndex).toEqual(1);
  });

  test("no track in the language leaves the server's default", () => {
    const carried = TrackCarry.tracksFor(
      prefs("jpn"),
      source([audio(1, "eng"), audio(2, "spa")]),
    );
    expect(carried.audioIndex).toEqual(null);
    expect(isServerDefault(carried)).toEqual(true);
  });

  // --- subtitles ---

  test("off carries as off whatever the server default is", () => {
    const carried = TrackCarry.tracksFor(
      prefs(null, SUBTITLES_OFF),
      source([subtitle(5, "eng", { default: true })], { defaultSubtitle: 5 }),
    );
    expect(carried.subtitles).toEqual(SUBTITLE_OFF);
    expect(isServerDefault(carried)).toEqual(false);
  });

  test("a carried subtitle language picks its text track", () => {
    const tracks = source([subtitle(5, "spa"), subtitle(6, "eng")]);
    const carried = TrackCarry.tracksFor(prefs(null, plainPref), tracks);
    expect(carried.subtitles).toEqual(subtitleTrack(6));
  });

  test("a forced or commentary subtitle never carries", () => {
    const tracks = source([
      subtitle(5, "eng", { forced: true }),
      subtitle(7, "eng", { title: "Commentary" }),
    ]);
    const carried = carry(sdhPref, tracks);
    expect(carried.subtitles).toEqual(SUBTITLE_SERVER_DEFAULT);
  });

  // --- SDH carries (owner decision, B2.6) ---

  test("an SDH preference takes an SDH track in the language over a plain one", () => {
    const tracks = source([
      subtitle(5, "eng"),
      sdhTrack(6, false, "English SDH"),
    ]);
    const carried = carry(sdhPref, tracks);
    expect(carried.subtitles).toEqual(subtitleTrack(6));
  });

  test("the server's hearing-impaired flag counts as SDH whatever the title", () => {
    const tracks = source([subtitle(5, "eng"), sdhTrack(6, true)]);
    const carried = carry(sdhPref, tracks);
    expect(carried.subtitles).toEqual(subtitleTrack(6));
  });

  test("an SDH preference falls back to a plain track in the language", () => {
    const carried = TrackCarry.tracksFor(
      prefs(null, sdhPref),
      source([subtitle(5, "spa"), subtitle(6, "eng")]),
    );
    expect(carried.subtitles).toEqual(subtitleTrack(6));
  });

  test("a plain preference takes a plain track before an SDH one", () => {
    const tracks = source([sdhTrack(5, true), subtitle(6, "eng")]);
    expect(carry(plainPref, tracks).subtitles).toEqual(subtitleTrack(6));
  });

  test("a plain preference falls back to an SDH track in the language", () => {
    const sdhOnly = source([sdhTrack(5, true)]);
    expect(carry(plainPref, sdhOnly).subtitles).toEqual(subtitleTrack(5));
  });

  test("a plain preference never falls back to a commentary or forced track", () => {
    const tracks = source([
      subtitle(5, "eng", { forced: true }),
      subtitle(6, "eng", { title: "Commentary" }),
    ]);
    expect(carry(plainPref, tracks).subtitles).toEqual(SUBTITLE_SERVER_DEFAULT);
  });

  // --- Off does not remove a forced track (owner decision) ---

  test("off leaves the server default when that default is forced", () => {
    const forcedDefault = source(
      [subtitle(5, "eng", { default: true, forced: true })],
      { defaultSubtitle: 5 },
    );
    const carried = carry(SUBTITLES_OFF, forcedDefault);
    expect(carried.subtitles).toEqual(SUBTITLE_SERVER_DEFAULT);
    expect(isServerDefault(carried)).toEqual(true);
  });

  test("a default that is forced by its title also survives off", () => {
    const titled = source(
      [subtitle(5, "eng", { default: true, title: "English [Forced]" })],
      { defaultSubtitle: 5 },
    );
    expect(carry(SUBTITLES_OFF, titled).subtitles).toEqual(
      SUBTITLE_SERVER_DEFAULT,
    );
  });

  test("off still turns off an ordinary default or none", () => {
    const ordinary = source([subtitle(5, "eng", { default: true })], {
      defaultSubtitle: 5,
    });
    expect(carry(SUBTITLES_OFF, ordinary).subtitles).toEqual(SUBTITLE_OFF);
    const forcedButNotDefault = source(
      [
        subtitle(5, "eng", { forced: true }),
        subtitle(6, "eng", { default: true }),
      ],
      { defaultSubtitle: 6 },
    );
    expect(carry(SUBTITLES_OFF, forcedButNotDefault).subtitles).toEqual(
      SUBTITLE_OFF,
    );
    expect(
      carry(SUBTITLES_OFF, source([subtitle(5, "eng")])).subtitles,
    ).toEqual(SUBTITLE_OFF);
  });

  test("an SDH preference still never picks a picture track", () => {
    const picture: MediaStreamInfo = { ...sdhTrack(5, true), codec: "pgssub" };
    const carried = carry(sdhPref, source([picture]));
    expect(carried.subtitles).toEqual(SUBTITLE_SERVER_DEFAULT);
  });

  test("a preference never picks a picture subtitle", () => {
    const tracks = source([
      subtitle(5, "eng", { codec: "pgssub" }),
      subtitle(6, "eng", { codec: "ass" }),
    ]);
    const carried = TrackCarry.tracksFor(prefs(null, plainPref), tracks);
    expect(carried.subtitles).toEqual(subtitleTrack(6));
    const onlyPicture = source([subtitle(5, "eng", { codec: "pgssub" })]);
    expect(
      TrackCarry.tracksFor(prefs(null, plainPref), onlyPicture).subtitles,
    ).toEqual(SUBTITLE_SERVER_DEFAULT);
  });

  test("a picture subtitle that is the server's own default stands untouched", () => {
    const tracks = source(
      [subtitle(5, "eng", { codec: "pgssub", default: true })],
      { defaultSubtitle: 5 },
    );
    const carried = TrackCarry.tracksFor(prefs(null, plainPref), tracks);
    // no override: the server's choice plays
    expect(carried.subtitles).toEqual(SUBTITLE_SERVER_DEFAULT);
  });

  test("no subtitle in the language leaves the server's default", () => {
    const carried = TrackCarry.tracksFor(
      prefs(null, subtitlesOn("jpn")),
      source([subtitle(5, "eng")]),
    );
    expect(carried.subtitles).toEqual(SUBTITLE_SERVER_DEFAULT);
  });

  test("audio and subtitles carry independently", () => {
    const carried = TrackCarry.tracksFor(
      prefs("spa", SUBTITLES_OFF),
      source([audio(1, "eng"), audio(2, "spa"), subtitle(5, "eng")]),
    );
    expect(carried).toEqual({ audioIndex: 2, subtitles: SUBTITLE_OFF });
  });

  // --- version ---

  test("a remembered version is used only while the item still offers it", () => {
    const sources = [source([], { id: "a" }), source([], { id: "b" })];
    expect(TrackCarry.version(mediaSourceId("b"), sources)).toEqual(
      mediaSourceId("b"),
    );
    expect(TrackCarry.version(mediaSourceId("gone"), sources)).toEqual(null);
    expect(TrackCarry.version(null, sources)).toEqual(null);
  });

  // --- the store ---

  test("the in-memory store keeps preferences per account", async () => {
    const store = new InMemoryTrackChoiceStore();
    await store.saveAudioLanguage(account, "es");
    await store.saveSubtitles(account, subtitlesOn("en"));
    expect(await store.preferences(account)).toEqual(
      prefs("es", subtitlesOn("en")),
    );
    expect(
      await store.preferences(libraryAccount(serverId("s"), userId("other"))),
    ).toEqual(prefs());
    await store.saveAudioLanguage(account, null);
    expect((await store.preferences(account)).audioLanguage).toEqual(null);
  });

  test("the version memory replaces an item's entry and keeps the most recent", () => {
    let memory = new VersionMemory();
    for (let i = 0; i < MAX_VERSIONS + 5; i++) {
      memory = memory.with(itemId(`item${i}`), mediaSourceId(`s${i}`));
    }
    expect(memory.entries.length).toEqual(MAX_VERSIONS);
    // the oldest fell off
    expect(memory.get(itemId("item0"))).toEqual(null);
    expect(memory.get(itemId("item204"))).toEqual(mediaSourceId("s204"));
    memory = memory.with(itemId("item100"), mediaSourceId("new"));
    expect(memory.get(itemId("item100"))).toEqual(mediaSourceId("new"));
    // one entry per item, the latest at the end
    expect(memory.entries[memory.entries.length - 1][0]).toEqual(
      itemId("item100"),
    );
    expect(memory.entries.length).toEqual(MAX_VERSIONS);
  });
});
