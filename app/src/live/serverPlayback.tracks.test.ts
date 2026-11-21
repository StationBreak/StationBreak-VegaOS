import {
  AccessToken,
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
  userId,
  itemId,
  type MediaSource,
  type Session,
  type TrackChoiceStore,
  type TrackPreferences,
} from "@stationbreak/core";
import { InMemoryTrackChoiceStore } from "@stationbreak/core/src/testing/inMemoryTrackChoiceStore";
import { HlsUrls } from "@stationbreak/jellyfin";
import {
  CHOICES_READ_LIMIT_MS,
  ServerPlaybackSource,
  type ServerMedia,
} from "./serverPlayback";

// Carried audio and subtitle language, and the remembered version, applied when a stream is described (#88, design doc
// B2.5 and B2.6): the viewer's choices come from the device's TrackChoiceStore, and nothing is ever written back.
// Synthetic ids and languages only.

const ITEM = "0123456789abcdef0123456789abcdef";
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

const audio = (index: number, language: string, isDefault: boolean) =>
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
const text = (index: number, language: string, isDefault: boolean) =>
  mediaStreamInfo(
    index,
    "SUBTITLE",
    "subrip",
    language,
    null,
    null,
    null,
    true,
    isDefault,
    false,
    "SEPARATE",
  );

/** A version with English (default) and Spanish audio and subtitles. */
function version(id: string, defaultSubtitle: number | null = 3): MediaSource {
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
      audio(2, "spa", false),
      text(3, "eng", true),
      text(4, "spa", false),
    ],
    1,
    defaultSubtitle,
  );
}

function mediaOf(sources: MediaSource[], asked: string[] = []): ServerMedia {
  return {
    playbackInfo: (_session, item) => {
      asked.push(item.value);
      return Promise.resolve(
        ok(
          playbackInfo(
            item,
            playSessionId("play-1"),
            sources,
            new HlsUrls(ADDRESS, item, null),
          ),
        ),
      );
    },
    stopEncoding: () => Promise.resolve(ok(undefined)),
    authorizedBytes: () => Promise.resolve(ok(new Uint8Array())),
  };
}

function query(url: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const pair of url.split("?")[1].split("&")) {
    const [k, v] = pair.split("=");
    out.set(decodeURIComponent(k), decodeURIComponent(v));
  }
  return out;
}

async function describeWith(
  store: TrackChoiceStore | undefined,
  sources: MediaSource[] = [version("src00001")],
) {
  const source = new ServerPlaybackSource(
    mediaOf(sources),
    () => SESSION,
    store === undefined ? {} : { tracks: store },
  );
  const target = await source.describe(ITEM, 0);
  if (target.kind !== "hlsMse") throw new Error("setup");
  return target;
}

describe("carried tracks and the remembered version (#88)", () => {
  it("with no choices stored, the server's own defaults play, as without a store", async () => {
    const without = await describeWith(undefined);
    const empty = await describeWith(new InMemoryTrackChoiceStore());
    expect(query(empty.playlistUrl).get("AudioStreamIndex")).toBe("1");
    expect(empty.subtitle?.language).toBe("en");
    expect(empty.playlistUrl).toBe(without.playlistUrl);
    expect(empty.subtitle).toEqual(without.subtitle);
  });

  it("a carried audio language picks that track of the source", async () => {
    const store = new InMemoryTrackChoiceStore();
    await store.saveAudioLanguage(ACCOUNT, "es");
    const target = await describeWith(store);
    expect(query(target.playlistUrl).get("AudioStreamIndex")).toBe("2");
  });

  it("a carried subtitle language shows that text track, from the server's own file URL", async () => {
    const store = new InMemoryTrackChoiceStore();
    await store.saveSubtitles(ACCOUNT, subtitlesOn("es"));
    const target = await describeWith(store);
    expect(target.subtitle).toEqual({
      url: `${ORIGIN}/Videos/${ITEM}/src00001/Subtitles/4/0/Stream.vtt`,
      language: "es",
    });
  });

  it("subtitles off carried shows none, whatever the server's default is", async () => {
    const store = new InMemoryTrackChoiceStore();
    await store.saveSubtitles(ACCOUNT, SUBTITLES_OFF);
    const target = await describeWith(store);
    expect(target.subtitle).toBeUndefined();
  });

  it("a language the source has no track in leaves the server's default, silently", async () => {
    const store = new InMemoryTrackChoiceStore();
    await store.saveAudioLanguage(ACCOUNT, "fr");
    await store.saveSubtitles(ACCOUNT, subtitlesOn("fr"));
    const target = await describeWith(store);
    expect(query(target.playlistUrl).get("AudioStreamIndex")).toBe("1");
    expect(target.subtitle?.language).toBe("en");
  });

  it("the remembered version plays while the item still offers it, and the report names it", async () => {
    const store = new InMemoryTrackChoiceStore();
    await store.saveVersion(ACCOUNT, itemId(ITEM), mediaSourceId("src00002"));
    const target = await describeWith(store, [
      version("src00001"),
      version("src00002"),
    ]);
    expect(query(target.playlistUrl).get("MediaSourceId")).toBe("src00002");
    expect(target.report?.sourceId.value).toBe("src00002");
  });

  it("a remembered version the item no longer offers is ignored: the server's default plays", async () => {
    const store = new InMemoryTrackChoiceStore();
    await store.saveVersion(ACCOUNT, itemId(ITEM), mediaSourceId("src00009"));
    const target = await describeWith(store, [version("src00001")]);
    expect(query(target.playlistUrl).get("MediaSourceId")).toBe("src00001");
  });

  it("the carried tracks are those of the chosen version, not the first one", async () => {
    const store = new InMemoryTrackChoiceStore();
    await store.saveVersion(ACCOUNT, itemId(ITEM), mediaSourceId("src00002"));
    await store.saveSubtitles(ACCOUNT, subtitlesOn("es"));
    const target = await describeWith(store, [
      version("src00001"),
      version("src00002"),
    ]);
    expect(target.subtitle?.url).toContain("/src00002/Subtitles/4/");
  });

  it("asks the store for this signed-in user and writes nothing", async () => {
    const inner = new InMemoryTrackChoiceStore();
    const seen: string[] = [];
    const writes: string[] = [];
    const store: TrackChoiceStore = {
      preferences: (account) => {
        seen.push(`${account.server.value}/${account.user.value}`);
        return inner.preferences(account);
      },
      version: (account, item) => inner.version(account, item),
      saveAudioLanguage: (...args) => {
        writes.push("audio");
        return inner.saveAudioLanguage(...args);
      },
      saveSubtitles: (...args) => {
        writes.push("subtitles");
        return inner.saveSubtitles(...args);
      },
      saveVersion: (...args) => {
        writes.push("version");
        return inner.saveVersion(...args);
      },
    };
    await describeWith(store);
    expect(seen).toEqual([`${SERVER_ID}/${USER_ID}`]);
    expect(writes).toEqual([]);
  });

  it("a store that throws is no choices, and the stream still plays", async () => {
    const broken: TrackChoiceStore = {
      preferences: () => Promise.reject(new Error("synthetic")),
      version: () => Promise.reject(new Error("synthetic")),
      saveAudioLanguage: () => Promise.resolve(false),
      saveSubtitles: () => Promise.resolve(false),
      saveVersion: () => Promise.resolve(false),
    };
    const target = await describeWith(broken);
    expect(query(target.playlistUrl).get("AudioStreamIndex")).toBe("1");
  });

  it("a store read that never answers is no choices after the limit: the tune is not held up for good", async () => {
    jest.useFakeTimers();
    try {
      const hangs: TrackChoiceStore = {
        ...new InMemoryTrackChoiceStore(),
        preferences: () => new Promise<TrackPreferences>(() => undefined),
        version: () => new Promise(() => undefined),
      } as unknown as TrackChoiceStore;
      const source = new ServerPlaybackSource(
        mediaOf([version("src00001")]),
        () => SESSION,
        { tracks: hangs },
      );
      let target: Awaited<ReturnType<typeof source.describe>> | null = null;
      const pending = source.describe(ITEM, 0).then((t) => {
        target = t;
      });
      await jest.advanceTimersByTimeAsync(CHOICES_READ_LIMIT_MS - 1);
      expect(target).toBeNull();
      await jest.advanceTimersByTimeAsync(1);
      await pending;
      expect((target as unknown as { kind: string }).kind).toBe("hlsMse");
    } finally {
      jest.useRealTimers();
    }
  });

  it("a describe overtaken while the store is read asks the server for nothing", async () => {
    let open!: (preferences: TrackPreferences) => void;
    const gate = new Promise<TrackPreferences>((resolve) => {
      open = resolve;
    });
    const store: TrackChoiceStore = {
      ...new InMemoryTrackChoiceStore(),
      preferences: () => gate,
      version: () => Promise.resolve(null),
    } as unknown as TrackChoiceStore;
    const asked: string[] = [];
    const source = new ServerPlaybackSource(
      mediaOf([version("src00001")], asked),
      () => SESSION,
      { tracks: store },
    );
    const pending = source.describe(ITEM, 0);
    // Let the describe get as far as the store read, then overtake it while the read is still waiting.
    await new Promise((resolve) => setTimeout(resolve, 0));
    source.release();
    open({ audioLanguage: null, subtitles: null });
    expect(await pending).toEqual({ kind: "none", reason: "noStream" });
    expect(asked).toEqual([]);
  });
});
