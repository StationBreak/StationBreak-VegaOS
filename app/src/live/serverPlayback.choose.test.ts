import {
  AccessToken,
  itemId,
  libraryAccount,
  mediaSource,
  mediaSourceId,
  mediaStreamInfo,
  ok,
  playbackInfo,
  playSessionId,
  serverAddress,
  serverId,
  subtitlesOn,
  SUBTITLES_OFF,
  trackPickers,
  userId,
  type MediaSource,
  type Session,
  type TrackChoiceStore,
  type TrackPickerChoice,
} from "@stationbreak/core";
import { InMemoryTrackChoiceStore } from "@stationbreak/core/src/testing/inMemoryTrackChoiceStore";
import { HlsUrls } from "@stationbreak/jellyfin";
import {
  CHOICE_SAVE_LIMIT_MS,
  ServerPlaybackSource,
  type ServerMedia,
} from "./serverPlayback";

// Choosing an audio track, a subtitle or a version from the pickers (#88, design doc B2.5): the choice applies to the
// programme on air at once (the next describe), and its language or version is kept on the device. Never written to the
// server; a choice that names another version or a stream the version lacks is refused. Synthetic ids and languages only.

const ITEM = "0123456789abcdef0123456789abcdef";
const OTHER_ITEM = "11111111111111111111111111111111";
const SERVER_ID = "fedcba9876543210fedcba9876543210";
const USER_ID = "0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f";
const ADDRESS = serverAddress("Https", "media.example", 443);
const ORIGIN = "https://media.example";

const SESSION = {
  userId: userId(USER_ID),
  token: new AccessToken("synthetic-token-0001"),
  server: { id: serverId(SERVER_ID), name: "Synthetic", version: "12.0.0" },
  address: ADDRESS,
  acknowledgement: null,
  isAdministrator: false,
} as unknown as Session;
const ACCOUNT = libraryAccount(serverId(SERVER_ID), userId(USER_ID));

const audio = (index: number, language: string, isDefault = false) =>
  mediaStreamInfo(
    index,
    "AUDIO",
    "aac",
    language,
    2,
    null,
    null,
    false,
    isDefault,
    false,
    null,
  );
const text = (index: number, language: string, delivery = "SEPARATE") =>
  mediaStreamInfo(
    index,
    "SUBTITLE",
    "subrip",
    language,
    null,
    null,
    null,
    true,
    false,
    false,
    delivery as "SEPARATE",
  );
const picture = (index: number, language: string) =>
  mediaStreamInfo(
    index,
    "SUBTITLE",
    "pgssub",
    language,
    null,
    null,
    null,
    false,
    false,
    false,
    "BURNED_IN",
  );

/** A version: two English audio tracks and a Spanish one, English and Spanish text subtitles, an embedded one, a picture one. */
function version(id: string, defaultSubtitle: number | null = 4): MediaSource {
  return mediaSource(
    mediaSourceId(id),
    null,
    "mkv",
    null,
    false,
    false,
    true,
    [
      audio(1, "eng", true),
      audio(2, "eng"),
      audio(3, "spa"),
      text(4, "eng"),
      text(5, "spa"),
      text(6, "fre", "IN_STREAM"),
      picture(7, "ger"),
    ],
    1,
    defaultSubtitle,
  );
}

function mediaOf(sources: MediaSource[], urls: string[] = []): ServerMedia {
  return {
    playbackInfo: (_session, item) =>
      Promise.resolve(
        ok(
          playbackInfo(
            item,
            playSessionId("play-1"),
            sources,
            new HlsUrls(ADDRESS, item, null),
          ),
        ),
      ),
    stopEncoding: () => Promise.resolve(ok(undefined)),
    authorizedBytes: (_s, url) => {
      urls.push(url);
      return Promise.resolve(ok(new Uint8Array()));
    },
  };
}

const query = (url: string): Map<string, string> =>
  new Map(
    url
      .split("?")[1]
      .split("&")
      .map((pair) => {
        const [k, v] = pair.split("=");
        return [decodeURIComponent(k), decodeURIComponent(v)] as const;
      }),
  );

async function started(
  sources: MediaSource[] = [version("src00001")],
  store: TrackChoiceStore | null = new InMemoryTrackChoiceStore(),
  session: () => Session | null = () => SESSION,
) {
  const source = new ServerPlaybackSource(
    mediaOf(sources),
    session,
    store === null ? {} : { tracks: store },
  );
  const target = await source.describe(ITEM, 0);
  if (target.kind !== "hlsMse") throw new Error("setup");
  return { source, target, store };
}

/** Chooses and waits for the device: the old three-way answer, with "appliedUnsaved" when it could not keep it. */
async function choose(
  source: ServerPlaybackSource,
  choice: TrackPickerChoice,
): Promise<string> {
  const chosen = source.tracks.choose(choice);
  const kept = await chosen.keep();
  return chosen.verdict === "applied" && !kept
    ? "appliedUnsaved"
    : chosen.verdict;
}

/** The rows of the live picker, so a test chooses what a viewer would. */
function rowChoice(
  source: ServerPlaybackSource,
  picker: "audio" | "subtitles" | "version",
  label: string,
): TrackPickerChoice {
  const playing = source.tracks.playing();
  if (playing === null) throw new Error("nothing plays");
  const row = trackPickers(playing)[picker].rows.find((r) => r.label === label);
  if (row === undefined) throw new Error(`no row ${label}`);
  return row.choice;
}

describe("what plays (#88)", () => {
  it("is null before anything is described, and after a release", async () => {
    const fresh = new ServerPlaybackSource(
      mediaOf([version("src00001")]),
      () => SESSION,
    );
    expect(fresh.tracks.playing()).toBeNull();
    const { source } = await started();
    expect(source.tracks.playing()).not.toBeNull();
    source.release();
    expect(source.tracks.playing()).toBeNull();
  });

  it("names the versions, the one that plays, its audio and subtitle, and the route", async () => {
    const { source } = await started([
      version("src00001"),
      version("src00002"),
    ]);
    const playing = source.tracks.playing();
    expect(playing?.sources.map((s) => s.id.value)).toEqual([
      "src00001",
      "src00002",
    ]);
    expect(playing?.sourceId.value).toBe("src00001");
    expect(playing?.audioIndex).toBeNull();
    expect(playing?.subtitle).toEqual({ kind: "serverDefault" });
    expect(playing?.transcoding).toBe(true);
  });

  it("is the carried choice when the viewer had one", async () => {
    const store = new InMemoryTrackChoiceStore();
    await store.saveAudioLanguage(ACCOUNT, "es");
    await store.saveSubtitles(ACCOUNT, subtitlesOn("es"));
    const { source } = await started([version("src00001")], store);
    expect(source.tracks.playing()?.audioIndex).toBe(3);
    expect(source.tracks.playing()?.subtitle).toEqual({
      kind: "track",
      index: 5,
    });
  });
});

describe("choosing an audio track", () => {
  it("applies at once to the next describe, exactly that track, and keeps its language for the next programme", async () => {
    const store = new InMemoryTrackChoiceStore();
    const { source } = await started([version("src00001")], store);
    // The second English track: the language alone would pick the default-flagged one, not this.
    const result = await choose(
      source,
      rowChoice(source, "audio", "English · 2.0 · AAC · 2"),
    );
    expect(result).toBe("applied");
    const again = await source.describe(ITEM, 0);
    if (again.kind !== "hlsMse") throw new Error("setup");
    expect(query(again.playlistUrl).get("AudioStreamIndex")).toBe("2");
    expect((await store.preferences(ACCOUNT)).audioLanguage).toBe("en");
    expect(source.tracks.playing()?.audioIndex).toBe(2);
  });

  it("the choice is the programme's: the next programme gets the language, not the track", async () => {
    const store = new InMemoryTrackChoiceStore();
    const { source } = await started([version("src00001")], store);
    await choose(source, rowChoice(source, "audio", "Spanish · 2.0 · AAC"));
    const next = await source.describe(OTHER_ITEM, 0);
    if (next.kind !== "hlsMse") throw new Error("setup");
    // The carried language picks the Spanish track again, through the store, not through the override.
    expect(query(next.playlistUrl).get("AudioStreamIndex")).toBe("3");
    const none = new ServerPlaybackSource(
      mediaOf([version("src00001")]),
      () => SESSION,
    );
    await none.describe(ITEM, 0);
    await choose(none, rowChoice(none, "audio", "Spanish · 2.0 · AAC"));
    const other = await none.describe(OTHER_ITEM, 0);
    if (other.kind !== "hlsMse") throw new Error("setup");
    expect(query(other.playlistUrl).get("AudioStreamIndex")).toBe("1");
  });

  it("choosing the track that plays does nothing and saves nothing", async () => {
    const store = new InMemoryTrackChoiceStore();
    const { source } = await started([version("src00001")], store);
    const result = await choose(
      source,
      rowChoice(source, "audio", "English · 2.0 · AAC"),
    );
    expect(result).toBe("unchanged");
    expect((await store.preferences(ACCOUNT)).audioLanguage).toBeNull();
  });
});

describe("choosing a subtitle", () => {
  it("a text track shows its file now and keeps its language and SDH flag", async () => {
    const store = new InMemoryTrackChoiceStore();
    const { source } = await started([version("src00001")], store);
    expect(
      await choose(source, rowChoice(source, "subtitles", "Spanish · Text")),
    ).toBe("applied");
    const again = await source.describe(ITEM, 0);
    if (again.kind !== "hlsMse") throw new Error("setup");
    expect(again.subtitle).toEqual({
      url: `${ORIGIN}/Videos/${ITEM}/src00001/Subtitles/5/0/Stream.vtt`,
      language: "es",
    });
    expect((await store.preferences(ACCOUNT)).subtitles).toEqual(
      subtitlesOn("es"),
    );
  });

  it("Off shows none and keeps off; Server default forgets the stored choice and the server decides again", async () => {
    const store = new InMemoryTrackChoiceStore();
    await store.saveSubtitles(ACCOUNT, subtitlesOn("es"));
    const { source } = await started([version("src00001")], store);
    expect(await choose(source, rowChoice(source, "subtitles", "Off"))).toBe(
      "applied",
    );
    const off = await source.describe(ITEM, 0);
    if (off.kind !== "hlsMse") throw new Error("setup");
    expect(off.subtitle).toBeUndefined();
    expect((await store.preferences(ACCOUNT)).subtitles).toEqual(SUBTITLES_OFF);

    expect(
      await choose(source, rowChoice(source, "subtitles", "Server default")),
    ).toBe("applied");
    const back = await source.describe(ITEM, 0);
    if (back.kind !== "hlsMse") throw new Error("setup");
    expect(back.subtitle?.language).toBe("en");
    expect((await store.preferences(ACCOUNT)).subtitles).toBeNull();
  });

  it("a track that is not a separate text file is burned in by the transcode, and its language is kept as a preference (Fire keeps a picture track)", async () => {
    const store = new InMemoryTrackChoiceStore();
    const { source } = await started([version("src00001")], store);
    await choose(source, rowChoice(source, "subtitles", "German · Picture"));
    const picture = await source.describe(ITEM, 0);
    if (picture.kind !== "hlsMse") throw new Error("setup");
    expect(picture.subtitle).toBeUndefined();
    expect(query(picture.playlistUrl).get("SubtitleStreamIndex")).toBe("7");
    expect(query(picture.playlistUrl).get("SubtitleMethod")).toBe("Encode");
    expect((await store.preferences(ACCOUNT)).subtitles).toEqual(
      subtitlesOn("de"),
    );
    await choose(source, rowChoice(source, "subtitles", "French · Text"));
    const embedded = await source.describe(ITEM, 0);
    if (embedded.kind !== "hlsMse") throw new Error("setup");
    expect(query(embedded.playlistUrl).get("SubtitleStreamIndex")).toBe("6");
    // An embedded text track is a text track: its language is kept.
    expect((await store.preferences(ACCOUNT)).subtitles).toEqual(
      subtitlesOn("fr"),
    );
  });

  it("choosing what shows does nothing", async () => {
    const { source } = await started();
    expect(
      await choose(source, rowChoice(source, "subtitles", "English · Text")),
    ).toBe("unchanged");
  });
});

describe("choosing a version", () => {
  it("plays that version at once, remembers it for the item, and takes the tracks from the carried language", async () => {
    const store = new InMemoryTrackChoiceStore();
    await store.saveAudioLanguage(ACCOUNT, "es");
    const { source } = await started(
      [version("src00001"), version("src00002")],
      store,
    );
    const choice = trackPickers(source.tracks.playing()!).version.rows[1]
      .choice;
    expect(await choose(source, choice)).toBe("applied");
    const again = await source.describe(ITEM, 0);
    if (again.kind !== "hlsMse") throw new Error("setup");
    expect(query(again.playlistUrl).get("MediaSourceId")).toBe("src00002");
    expect(again.report?.sourceId.value).toBe("src00002");
    expect(query(again.playlistUrl).get("AudioStreamIndex")).toBe("3");
    expect((await store.version(ACCOUNT, itemId(ITEM)))?.value).toBe(
      "src00002",
    );
  });

  it("a track chosen on one version is not carried onto another by index: a version choice names no track", async () => {
    // With nothing kept on the device, only the programme's own choice could carry: it must not.
    const { source } = await started(
      [version("src00001"), version("src00002")],
      null,
    );
    await choose(source, rowChoice(source, "audio", "Spanish · 2.0 · AAC"));
    await choose(
      source,
      trackPickers(source.tracks.playing()!).version.rows[1].choice,
    );
    const again = await source.describe(ITEM, 0);
    if (again.kind !== "hlsMse") throw new Error("setup");
    expect(query(again.playlistUrl).get("MediaSourceId")).toBe("src00002");
    expect(query(again.playlistUrl).get("AudioStreamIndex")).toBe("1");
  });

  it("with the language kept on the device, the new version plays that language", async () => {
    const { source } = await started([
      version("src00001"),
      version("src00002"),
    ]);
    await choose(source, rowChoice(source, "audio", "Spanish · 2.0 · AAC"));
    await choose(
      source,
      trackPickers(source.tracks.playing()!).version.rows[1].choice,
    );
    const again = await source.describe(ITEM, 0);
    if (again.kind !== "hlsMse") throw new Error("setup");
    expect(query(again.playlistUrl).get("AudioStreamIndex")).toBe("3");
  });
});

describe("a choice that is stale is refused", () => {
  it("another version's choice, a stream the version lacks, a stream of the wrong kind, and a version not offered", async () => {
    const store = new InMemoryTrackChoiceStore();
    const { source } = await started([version("src00001")], store);
    const stale: TrackPickerChoice[] = [
      {
        kind: "audio",
        sourceId: mediaSourceId("src00009"),
        index: 3,
        language: "es",
      },
      {
        kind: "audio",
        sourceId: mediaSourceId("src00001"),
        index: 99,
        language: "es",
      },
      // An index that exists, but is a subtitle, not audio.
      {
        kind: "audio",
        sourceId: mediaSourceId("src00001"),
        index: 4,
        language: "en",
      },
      {
        kind: "subtitle",
        sourceId: mediaSourceId("src00002"),
        index: 5,
        language: "es",
        hearingImpaired: false,
        text: true,
      },
      {
        kind: "subtitle",
        sourceId: mediaSourceId("src00001"),
        index: 1,
        language: "en",
        hearingImpaired: false,
        text: true,
      },
      { kind: "version", sourceId: mediaSourceId("src00009") },
    ];
    for (const choice of stale) {
      expect(await choose(source, choice)).toBe("stale");
    }
    expect(await store.preferences(ACCOUNT)).toEqual({
      audioLanguage: null,
      subtitles: null,
    });
  });

  it("after a sign-out or another sign-in, nothing is chosen on or saved; an equal copy of the session is the same session", async () => {
    const store = new InMemoryTrackChoiceStore();
    let current: Session | null = SESSION;
    const { source } = await started(
      [version("src00001")],
      store,
      () => current,
    );
    const choice = rowChoice(source, "audio", "Spanish · 2.0 · AAC");
    current = null;
    expect(await choose(source, choice)).toBe("busy");
    // Another user, or the same user signed in again (another token): not this programme's session.
    current = {
      ...SESSION,
      userId: userId("a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0"),
    } as Session;
    expect(await choose(source, choice)).toBe("busy");
    current = {
      ...SESSION,
      token: new AccessToken("synthetic-token-0002"),
    } as Session;
    expect(await choose(source, choice)).toBe("busy");
    expect(source.tracks.playing()).toBeNull();
    expect((await store.preferences(ACCOUNT)).audioLanguage).toBeNull();
    // A copy that holds the same server, user and token is the same sign-in.
    current = { ...SESSION } as Session;
    expect(source.tracks.playing()).not.toBeNull();
    expect(await choose(source, choice)).toBe("applied");
    expect((await store.preferences(ACCOUNT)).audioLanguage).toBe("es");
  });
});

describe("busy is not stale", () => {
  it("nothing is chosen on while a stream is being described, after a release, or before any describe: busy, and nothing is kept", async () => {
    const store = new InMemoryTrackChoiceStore();
    const fresh = new ServerPlaybackSource(
      mediaOf([version("src00001")]),
      () => SESSION,
      { tracks: store },
    );
    const off: TrackPickerChoice = { kind: "subtitleOff" };
    expect(fresh.tracks.choose(off).verdict).toBe("busy");
    const { source } = await started([version("src00001")], store);
    source.release();
    expect(source.tracks.choose(off).verdict).toBe("busy");
    // A describe in flight: no programme is known until it lands.
    const pending = source.describe(ITEM, 0);
    expect(source.tracks.choose(off).verdict).toBe("busy");
    await pending;
    const chosen = source.tracks.choose(off);
    expect(chosen.verdict).toBe("applied");
    await chosen.keep();
    expect((await store.preferences(ACCOUNT)).subtitles).toEqual(SUBTITLES_OFF);
  });
});

describe("a choice made while an earlier one is still being kept", () => {
  it("a revert to the original is not lost: it is judged against what the first choice made of the programme", async () => {
    const inner = new InMemoryTrackChoiceStore();
    const releases: Array<() => void> = [];
    const slow: TrackChoiceStore = {
      preferences: (a) => inner.preferences(a),
      version: (a, i) => inner.version(a, i),
      // Each save waits until the test lets it go, in the order they were asked.
      saveAudioLanguage: (a, l) =>
        new Promise<boolean>((resolve) => {
          releases.push(() => void inner.saveAudioLanguage(a, l).then(resolve));
        }),
      saveSubtitles: (a, c) => inner.saveSubtitles(a, c),
      saveVersion: (a, i, v) => inner.saveVersion(a, i, v),
    };
    const { source } = await started([version("src00001")], slow);
    const spanish = rowChoice(source, "audio", "Spanish · 2.0 · AAC");
    const original = rowChoice(source, "audio", "English · 2.0 · AAC");
    const first = source.tracks.choose(spanish);
    // The viewer goes back to the first track before the device has kept the Spanish one.
    const second = source.tracks.choose(original);
    expect(first.verdict).toBe("applied");
    expect(second.verdict).toBe("applied");
    // Both played: the device is asked for each.
    const firstKept = first.keep();
    const secondKept = second.keep();
    releases.forEach((release) => release());
    expect(await firstKept).toBe(true);
    expect(await secondKept).toBe(true);
    const again = await source.describe(ITEM, 0);
    if (again.kind !== "hlsMse") throw new Error("setup");
    expect(query(again.playlistUrl).get("AudioStreamIndex")).toBe("1");
  });

  it("choosing the same thing twice in that window is the second time unchanged", async () => {
    const { source } = await started();
    const spanish = rowChoice(source, "audio", "Spanish · 2.0 · AAC");
    const first = source.tracks.choose(spanish);
    expect(source.tracks.choose(spanish).verdict).toBe("unchanged");
    expect(first.verdict).toBe("applied");
    await first.keep();
  });
});

describe("after a version choice that has not played yet", () => {
  it("a track of the new version is never 'unchanged': its tracks come from what is carried, which the choice cannot see", async () => {
    const { source } = await started([
      version("src00001"),
      version("src00002"),
    ]);
    await choose(
      source,
      trackPickers(source.tracks.playing()!).version.rows[1].choice,
    );
    // Index 1 is the server's default audio of the new version: still a choice to make, not a no-op.
    expect(
      await choose(source, {
        kind: "audio",
        sourceId: mediaSourceId("src00002"),
        index: 1,
        language: "en",
      }),
    ).toBe("applied");
    // And a track of the version still playing is stale now: the programme is turning into the other one.
    expect(
      await choose(source, {
        kind: "audio",
        sourceId: mediaSourceId("src00001"),
        index: 3,
        language: "es",
      }),
    ).toBe("stale");
  });
});

describe("a version choice reverted before it plays", () => {
  it("the tracks are not known any more, so picking the track that played is a choice, not a no-op", async () => {
    const { source } = await started([
      version("src00001"),
      version("src00002"),
    ]);
    await choose(source, rowChoice(source, "audio", "Spanish · 2.0 · AAC"));
    await source.describe(ITEM, 0);
    const other = trackPickers(source.tracks.playing()!).version.rows[1].choice;
    const back = trackPickers(source.tracks.playing()!).version.rows[0].choice;
    await choose(source, other);
    await choose(source, back);
    const spanish: TrackPickerChoice = {
      kind: "audio",
      sourceId: mediaSourceId("src00001"),
      index: 3,
      language: "es",
    };
    expect(await choose(source, spanish)).toBe("applied");
  });
});

describe("an audio track with no language", () => {
  it("plays for this programme and forgets the carried language (Fire keeps null)", async () => {
    const store = new InMemoryTrackChoiceStore();
    await store.saveAudioLanguage(ACCOUNT, "es");
    const unlabelled = mediaSource(
      mediaSourceId("src00001"),
      null,
      "mkv",
      null,
      false,
      false,
      true,
      [
        audio(1, "eng", true),
        mediaStreamInfo(
          2,
          "AUDIO",
          "aac",
          "und",
          2,
          null,
          null,
          false,
          false,
          false,
          null,
        ),
      ],
      1,
      null,
    );
    const { source } = await started([unlabelled], store);
    const choice = trackPickers(source.tracks.playing()!).audio.rows.find((r) =>
      r.label.startsWith("Unknown"),
    )!.choice;
    expect(await choose(source, choice)).toBe("applied");
    expect((await store.preferences(ACCOUNT)).audioLanguage).toBeNull();
    const again = await source.describe(ITEM, 0);
    if (again.kind !== "hlsMse") throw new Error("setup");
    expect(query(again.playlistUrl).get("AudioStreamIndex")).toBe("2");
  });
});

describe("what is kept comes from the stream, not from the caller", () => {
  it("a choice that names a stream of another language, or the wrong kind of subtitle, is kept as the stream is", async () => {
    const store = new InMemoryTrackChoiceStore();
    const { source } = await started([version("src00001")], store);
    // Index 3 is Spanish audio; the caller says French.
    await choose(source, {
      kind: "audio",
      sourceId: mediaSourceId("src00001"),
      index: 3,
      language: "fr",
    });
    expect((await store.preferences(ACCOUNT)).audioLanguage).toBe("es");
    // Index 7 is a German picture subtitle; the caller says it is text, Spanish, SDH: it is kept as the stream is.
    await choose(source, {
      kind: "subtitle",
      sourceId: mediaSourceId("src00001"),
      index: 7,
      language: "es",
      hearingImpaired: true,
      text: true,
    });
    expect((await store.preferences(ACCOUNT)).subtitles).toEqual(
      subtitlesOn("de"),
    );
    // Index 5 is Spanish text; the caller says picture and French: kept as Spanish.
    await choose(source, {
      kind: "subtitle",
      sourceId: mediaSourceId("src00001"),
      index: 5,
      language: "fr",
      hearingImpaired: true,
      text: false,
    });
    expect((await store.preferences(ACCOUNT)).subtitles).toEqual(
      subtitlesOn("es"),
    );
  });
});

describe("the choice does not wait for the device", () => {
  it("applies at once while a save hangs: the next describe plays it, and `kept` says false after the limit", async () => {
    const hanging: TrackChoiceStore = {
      preferences: () =>
        Promise.resolve({ audioLanguage: null, subtitles: null }),
      version: () => Promise.resolve(null),
      saveAudioLanguage: () => new Promise<boolean>(() => undefined),
      saveSubtitles: () => Promise.resolve(true),
      saveVersion: () => Promise.resolve(true),
    };
    const { source } = await started([version("src00001")], hanging);
    jest.useFakeTimers();
    try {
      const chosen = source.tracks.choose(
        rowChoice(source, "audio", "Spanish · 2.0 · AAC"),
      );
      expect(chosen.verdict).toBe("applied");
      // No timer has run: the choice already plays.
      const again = await source.describe(ITEM, 0);
      if (again.kind !== "hlsMse") throw new Error("setup");
      expect(query(again.playlistUrl).get("AudioStreamIndex")).toBe("3");
      let settled: boolean | null = null;
      void chosen.keep().then((saved) => {
        settled = saved;
      });
      await jest.advanceTimersByTimeAsync(CHOICE_SAVE_LIMIT_MS - 1);
      expect(settled).toBeNull();
      await jest.advanceTimersByTimeAsync(1);
      expect(settled).toBe(false);
    } finally {
      jest.useRealTimers();
    }
  });

  it("a store that throws or rejects is `kept` false, never a rejection", async () => {
    const broken: TrackChoiceStore = {
      preferences: () =>
        Promise.resolve({ audioLanguage: null, subtitles: null }),
      version: () => Promise.resolve(null),
      saveAudioLanguage: () => {
        throw new Error("synthetic");
      },
      saveSubtitles: () => Promise.reject(new Error("synthetic")),
      saveVersion: () => Promise.resolve(true),
    };
    const { source } = await started([version("src00001")], broken);
    const audioChoice = source.tracks.choose(
      rowChoice(source, "audio", "Spanish · 2.0 · AAC"),
    );
    expect(await audioChoice.keep()).toBe(false);
    const off = source.tracks.choose({ kind: "subtitleOff" });
    expect(await off.keep()).toBe(false);
  });
});

describe("what plays, as the pickers read it", () => {
  it("a carried subtitle that cannot be shown (a picture one, or one inside the stream) reads as off, not as a selected invisible row", async () => {
    const store = new InMemoryTrackChoiceStore();
    // The carried choice is French, whose only track is inside the stream: nothing shows.
    await store.saveSubtitles(ACCOUNT, subtitlesOn("fr"));
    const { source, target } = await started([version("src00001")], store);
    expect(target.subtitle).toBeUndefined();
    expect(source.tracks.playing()?.subtitle).toEqual({ kind: "off" });
    // A carried Spanish text track shows, so it is the one that plays.
    await store.saveSubtitles(ACCOUNT, subtitlesOn("es"));
    const spanish = await started([version("src00001")], store);
    expect(spanish.source.tracks.playing()?.subtitle).toEqual({
      kind: "track",
      index: 5,
    });
  });

  it("the server's default that shows stays serverDefault; one that cannot show reads as off", async () => {
    const { source } = await started([version("src00001", 4)]);
    expect(source.tracks.playing()?.subtitle).toEqual({
      kind: "serverDefault",
    });
    const embedded = await started([version("src00001", 6)]);
    expect(embedded.source.tracks.playing()?.subtitle).toEqual({ kind: "off" });
    const none = await started([version("src00001", null)]);
    expect(none.source.tracks.playing()?.subtitle).toEqual({ kind: "off" });
  });
});

describe("saving", () => {
  it("a store that fails or hangs still applies the choice for this programme, and says it was not kept", async () => {
    const failing = new InMemoryTrackChoiceStore();
    failing.failSave = true;
    const { source } = await started([version("src00001")], failing);
    expect(
      await choose(source, rowChoice(source, "audio", "Spanish · 2.0 · AAC")),
    ).toBe("appliedUnsaved");
    const again = await source.describe(ITEM, 0);
    if (again.kind !== "hlsMse") throw new Error("setup");
    expect(query(again.playlistUrl).get("AudioStreamIndex")).toBe("3");

    const hanging: TrackChoiceStore = {
      ...new InMemoryTrackChoiceStore(),
      preferences: () =>
        Promise.resolve({ audioLanguage: null, subtitles: null }),
      version: () => Promise.resolve(null),
      saveAudioLanguage: () => new Promise<boolean>(() => undefined),
    } as unknown as TrackChoiceStore;
    jest.useFakeTimers();
    try {
      const held = await started([version("src00001")], hanging);
      const pending = choose(
        held.source,
        rowChoice(held.source, "audio", "Spanish · 2.0 · AAC"),
      );
      await jest.advanceTimersByTimeAsync(5_000);
      expect(await pending).toBe("appliedUnsaved");
    } finally {
      jest.useRealTimers();
    }
  });

  it("without a store the choice applies for the programme and there is nothing to keep", async () => {
    const { source } = await started([version("src00001")], null);
    expect(
      await choose(source, rowChoice(source, "audio", "Spanish · 2.0 · AAC")),
    ).toBe("applied");
  });

  it("writes only to the device store: the server is asked for nothing by a choice", async () => {
    const calls: string[] = [];
    const media = mediaOf([version("src00001")]);
    const counted: ServerMedia = {
      ...media,
      playbackInfo: (...args) => {
        calls.push("playbackInfo");
        return media.playbackInfo(...args);
      },
      stopEncoding: (...args) => {
        calls.push("stop");
        return media.stopEncoding(...args);
      },
    };
    const source = new ServerPlaybackSource(counted, () => SESSION, {
      tracks: new InMemoryTrackChoiceStore(),
    });
    await source.describe(ITEM, 0);
    const before = [...calls];
    await choose(source, rowChoice(source, "audio", "Spanish · 2.0 · AAC"));
    expect(calls).toEqual(before);
  });
});

describe("a choice is kept only once it has played (Fire Switching.kt `remember`)", () => {
  it("writes nothing until keep() is called, and keeps what the stream is, once however often it is called", async () => {
    const store = new InMemoryTrackChoiceStore();
    const save = jest.spyOn(store, "saveAudioLanguage");
    const { source } = await started([version("src00001")], store);
    const chosen = source.tracks.choose(
      rowChoice(source, "audio", "Spanish · 2.0 · AAC"),
    );
    expect(chosen.verdict).toBe("applied");
    // The next describe already plays it, but the device has not been asked.
    expect(save).not.toHaveBeenCalled();
    expect((await store.preferences(ACCOUNT)).audioLanguage).toBeNull();
    expect(await chosen.keep()).toBe(true);
    expect(await chosen.keep()).toBe(true);
    expect(save).toHaveBeenCalledTimes(1);
    expect((await store.preferences(ACCOUNT)).audioLanguage).toBe("es");
  });

  it("a choice that did not play is undone: the next describe plays what played before, and nothing is kept", async () => {
    const store = new InMemoryTrackChoiceStore();
    const { source } = await started([version("src00001")], store);
    const chosen = source.tracks.choose(
      rowChoice(source, "audio", "Spanish · 2.0 · AAC"),
    );
    chosen.revert();
    const again = await source.describe(ITEM, 0);
    if (again.kind !== "hlsMse") throw new Error("setup");
    expect(query(again.playlistUrl).get("AudioStreamIndex")).toBe("1");
    expect((await store.preferences(ACCOUNT)).audioLanguage).toBeNull();
  });

  it("an undone choice brings back the choice made before it, not the first", async () => {
    const { source } = await started([version("src00001")]);
    const first = source.tracks.choose(
      rowChoice(source, "audio", "Spanish · 2.0 · AAC"),
    );
    expect(first.verdict).toBe("applied");
    await first.keep();
    const second = source.tracks.choose({ kind: "subtitleOff" });
    second.revert();
    const again = await source.describe(ITEM, 0);
    if (again.kind !== "hlsMse") throw new Error("setup");
    expect(query(again.playlistUrl).get("AudioStreamIndex")).toBe("3");
  });

  it("reverting an older choice once a newer one has replaced it changes nothing", async () => {
    const { source } = await started([version("src00001")]);
    const first = source.tracks.choose(
      rowChoice(source, "audio", "Spanish · 2.0 · AAC"),
    );
    const second = source.tracks.choose({ kind: "subtitleOff" });
    expect(second.verdict).toBe("applied");
    first.revert();
    const again = await source.describe(ITEM, 0);
    if (again.kind !== "hlsMse") throw new Error("setup");
    expect(query(again.playlistUrl).get("AudioStreamIndex")).toBe("3");
  });

  it("a verdict that is not applied has nothing to keep or to undo", async () => {
    const store = new InMemoryTrackChoiceStore();
    const { source } = await started([version("src00001")], store);
    const busyStore = jest.spyOn(store, "saveSubtitles");
    source.release();
    const busy = source.tracks.choose({ kind: "subtitleOff" });
    expect(busy.verdict).toBe("busy");
    busy.revert();
    expect(await busy.keep()).toBe(true);
    expect(busyStore).not.toHaveBeenCalled();
  });

  it("a commentary track is never kept for the next programme, as Fire's neverCarries says", async () => {
    const commentary = mediaStreamInfo(
      9,
      "AUDIO",
      "aac",
      "eng",
      2,
      null,
      null,
      false,
      false,
      false,
      null,
      null,
      null,
      null,
      null,
      "Director commentary",
    );
    const base = version("src00001");
    const withCommentary = mediaSource(
      mediaSourceId("src00001"),
      null,
      "mkv",
      null,
      false,
      false,
      true,
      [...base.streams, commentary],
      1,
      4,
    );
    const store = new InMemoryTrackChoiceStore();
    const save = jest.spyOn(store, "saveAudioLanguage");
    const { source } = await started([withCommentary], store);
    const playing = source.tracks.playing();
    if (playing === null) throw new Error("nothing plays");
    const row = trackPickers(playing).audio.rows.find((r) =>
      r.label.includes("Commentary"),
    );
    if (row === undefined) throw new Error("no commentary row");
    const chosen = source.tracks.choose(row.choice);
    expect(chosen.verdict).toBe("applied");
    expect(await chosen.keep()).toBe(true);
    expect(save).not.toHaveBeenCalled();
  });
});
