// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import {
  MAX_VERSIONS,
  SUBTITLES_OFF,
  itemId,
  libraryAccount,
  mediaSourceId,
  serverId,
  subtitlesOn,
  trackPreferences,
  type SubtitlePreference,
} from "@stationbreak/core";
import type { KeyValueStore } from "../channels/choicesStore";
import { DeviceTrackChoiceStore } from "./deviceTrackChoiceStore";

// The real AsyncStorage is never touched: every store here is given a fake.
jest.mock(
  "@react-native-async-storage/async-storage",
  () => ({ __esModule: true, default: {} }),
  { virtual: true },
);

const SERVER = "a".repeat(32);
const USER_A = "b".repeat(32);
const USER_B = "c".repeat(32);

// The account's ids are the planner's: 32 lower-case hex digits.
const account = libraryAccount(serverId(SERVER), {
  idKind: "UserId",
  value: USER_A,
});
const other = libraryAccount(serverId(SERVER), {
  idKind: "UserId",
  value: USER_B,
});

class MemoryStore implements KeyValueStore {
  readonly values = new Map<string, string>();
  failGet = false;
  failSet = false;

  getItem(key: string): Promise<string | null> {
    if (this.failGet)
      return Promise.reject(new Error("synthetic read failure"));
    return Promise.resolve(this.values.get(key) ?? null);
  }

  setItem(key: string, value: string): Promise<void> {
    if (this.failSet)
      return Promise.reject(new Error("synthetic write failure"));
    this.values.set(key, value);
    return Promise.resolve();
  }

  removeItem(key: string): Promise<void> {
    this.values.delete(key);
    return Promise.resolve();
  }

  /** The one stored record's key. */
  get key(): string {
    return [...this.values.keys()][0];
  }
}

function fixture() {
  const memory = new MemoryStore();
  return { memory, store: new DeviceTrackChoiceStore(memory) };
}

describe("DeviceTrackChoiceStore", () => {
  it("reads nothing saved as empty", async () => {
    const { store } = fixture();
    expect(await store.preferences(account)).toEqual(trackPreferences());
    expect(await store.version(account, itemId("i1"))).toBeNull();
  });

  it("keeps preferences across a reopen", async () => {
    const { memory, store } = fixture();
    expect(await store.saveAudioLanguage(account, "es")).toBe(true);
    expect(await store.saveSubtitles(account, subtitlesOn("en"))).toBe(true);
    const reopened = new DeviceTrackChoiceStore(memory);
    expect(await reopened.preferences(account)).toEqual(
      trackPreferences("es", subtitlesOn("en")),
    );
    expect(await store.saveSubtitles(account, SUBTITLES_OFF)).toBe(true);
    const after = await reopened.preferences(account);
    expect(after.subtitles).toEqual(SUBTITLES_OFF);
    expect(after.audioLanguage).toBe("es");
  });

  it("clears the audio choice when saving no language", async () => {
    const { store } = fixture();
    await store.saveAudioLanguage(account, "es");
    await store.saveAudioLanguage(account, null);
    expect((await store.preferences(account)).audioLanguage).toBeNull();
  });

  it("remembers a version per item", async () => {
    const { store } = fixture();
    expect(
      await store.saveVersion(account, itemId("i1"), mediaSourceId("a")),
    ).toBe(true);
    expect(
      await store.saveVersion(account, itemId("i2"), mediaSourceId("b")),
    ).toBe(true);
    expect(
      await store.saveVersion(account, itemId("i1"), mediaSourceId("c")),
    ).toBe(true);
    expect(await store.version(account, itemId("i1"))).toEqual(
      mediaSourceId("c"),
    );
    expect(await store.version(account, itemId("i2"))).toEqual(
      mediaSourceId("b"),
    );
  });

  it("keeps only the most recent versions", async () => {
    const { store } = fixture();
    for (let i = 0; i < MAX_VERSIONS + 3; i++) {
      await store.saveVersion(account, itemId(`i${i}`), mediaSourceId(`s${i}`));
    }
    expect(await store.version(account, itemId("i0"))).toBeNull();
    expect(await store.version(account, itemId("i202"))).toEqual(
      mediaSourceId("s202"),
    );
  });

  it("keeps a full record of the longest IDs under the read limit", async () => {
    const { memory, store } = fixture();
    for (let i = 0; i < MAX_VERSIONS; i++) {
      const tag = String(i).padStart(3, "0");
      await store.saveVersion(
        account,
        itemId(`${tag}${"x".repeat(125)}`),
        mediaSourceId(`${tag}${"y".repeat(125)}`),
      );
    }
    expect(memory.values.get(memory.key)!.length).toBeLessThanOrEqual(65536);
    const last = String(MAX_VERSIONS - 1).padStart(3, "0");
    expect(
      await store.version(account, itemId(`${last}${"x".repeat(125)}`)),
    ).toEqual(mediaSourceId(`${last}${"y".repeat(125)}`));
  });

  it("gives another account its own record", async () => {
    const { store } = fixture();
    await store.saveAudioLanguage(account, "es");
    await store.saveVersion(account, itemId("i1"), mediaSourceId("a"));
    expect(await store.preferences(other)).toEqual(trackPreferences());
    expect(await store.version(other, itemId("i1"))).toBeNull();
  });

  it("puts no server or user ID in the stored text, and keys by the planner rule", async () => {
    const { memory, store } = fixture();
    await store.saveAudioLanguage(account, "es");
    expect(memory.key).toBe(`stationbreak.tracks.v1.${SERVER}.${USER_A}`);
    expect(memory.values.get(memory.key)).not.toContain(SERVER);
    expect(memory.values.get(memory.key)).not.toContain(USER_A);
  });

  it("stores nothing for an account whose IDs are not planner IDs", async () => {
    const { memory, store } = fixture();
    const odd = libraryAccount(serverId("Server-A"), {
      idKind: "UserId",
      value: "user-a",
    });
    expect(await store.saveAudioLanguage(odd, "es")).toBe(false);
    expect(await store.saveSubtitles(odd, SUBTITLES_OFF)).toBe(false);
    expect(await store.saveVersion(odd, itemId("i1"), mediaSourceId("a"))).toBe(
      false,
    );
    expect(memory.values.size).toBe(0);
    expect(await store.preferences(odd)).toEqual(trackPreferences());
  });

  it("refuses a value that is not a canonical language or an ID shape", async () => {
    const { memory, store } = fixture();
    expect(await store.saveAudioLanguage(account, "e\nv=x")).toBe(false);
    expect(await store.saveAudioLanguage(account, "spa")).toBe(false);
    expect(await store.saveAudioLanguage(account, "ES")).toBe(false);
    expect(await store.saveSubtitles(account, subtitlesOn("en\n"))).toBe(false);
    expect(await store.saveSubtitles(account, subtitlesOn("und"))).toBe(false);
    expect(
      await store.saveVersion(
        account,
        itemId("i1"),
        mediaSourceId("a".repeat(129)),
      ),
    ).toBe(false);
    expect(memory.values.size).toBe(0);
    expect(await store.preferences(account)).toEqual(trackPreferences());
  });

  it("reads what it can from a record with bad parts", async () => {
    const { memory, store } = fixture();
    await store.saveAudioLanguage(account, "es");
    memory.values.set(
      memory.key,
      JSON.stringify({
        version: 1,
        audio: "es",
        subtitles: { kind: "on", language: "zz9", hearingImpaired: false },
        versions: [
          "junk",
          ["only-one"],
          ["", "src"],
          ["ok-item", "bad id"],
          ["ok-item", "src"],
          ["x", 5],
        ],
      }),
    );
    const read = await store.preferences(account);
    expect(read.audioLanguage).toBe("es");
    expect(read.subtitles).toBeNull();
    expect(await store.version(account, itemId("ok-item"))).toEqual(
      mediaSourceId("src"),
    );
  });

  it.each([
    ["not JSON", "{oops"],
    ["a list", "[]"],
    ["another version", JSON.stringify({ version: 2, audio: "es" })],
    ["no version", JSON.stringify({ audio: "es" })],
    [
      "too long",
      JSON.stringify({ version: 1, audio: "es", pad: "x".repeat(70000) }),
    ],
  ])("reads a record that is %s as empty", async (_name, text) => {
    const { memory, store } = fixture();
    memory.values.set(`stationbreak.tracks.v1.${SERVER}.${USER_A}`, text);
    expect(await store.preferences(account)).toEqual(trackPreferences());
    expect(await store.version(account, itemId("i1"))).toBeNull();
  });

  it("reads a subtitle choice with extra fields as none, and the hearing-impaired bit as stored", async () => {
    const { memory, store } = fixture();
    await store.saveSubtitles(account, subtitlesOn("en", true));
    const reopened = new DeviceTrackChoiceStore(memory);
    expect((await reopened.preferences(account)).subtitles).toEqual(
      subtitlesOn("en", true),
    );
    await store.saveSubtitles(account, subtitlesOn("en"));
    expect((await reopened.preferences(account)).subtitles).toEqual(
      subtitlesOn("en"),
    );
    memory.values.set(
      memory.key,
      JSON.stringify({
        version: 1,
        audio: null,
        subtitles: { kind: "off", extra: 1 },
        versions: [],
      }),
    );
    expect((await reopened.preferences(account)).subtitles).toBeNull();
  });

  it("refuses a subtitle choice a read would drop", async () => {
    const { store } = fixture();
    const extra = {
      ...subtitlesOn("en"),
      extra: 1,
    } as unknown as SubtitlePreference;
    expect(await store.saveSubtitles(account, extra)).toBe(false);
    const notBoolean = {
      kind: "on",
      language: "en",
      hearingImpaired: "yes",
    } as unknown as SubtitlePreference;
    expect(await store.saveSubtitles(account, notBoolean)).toBe(false);
  });

  it("hands the decision back to the server when saving no subtitle choice", async () => {
    const { store } = fixture();
    await store.saveAudioLanguage(account, "es");
    await store.saveSubtitles(account, SUBTITLES_OFF);
    expect(await store.saveSubtitles(account, null)).toBe(true);
    const read = await store.preferences(account);
    expect(read.subtitles).toBeNull();
    expect(read.audioLanguage).toBe("es");
  });

  it("answers a fault with false or an empty read, never an exception, and never overwrites on a failed read", async () => {
    const { memory, store } = fixture();
    await store.saveAudioLanguage(account, "es");
    memory.failSet = true;
    expect(await store.saveSubtitles(account, SUBTITLES_OFF)).toBe(false);
    expect(
      await store.saveVersion(account, itemId("i1"), mediaSourceId("a")),
    ).toBe(false);
    memory.failSet = false;
    memory.failGet = true;
    expect(await store.preferences(account)).toEqual(trackPreferences());
    expect(await store.version(account, itemId("i1"))).toBeNull();
    expect(
      await store.saveVersion(account, itemId("i1"), mediaSourceId("a")),
    ).toBe(false);
    memory.failGet = false;
    expect((await store.preferences(account)).audioLanguage).toBe("es");
  });

  it("does not lose a save when two run at once", async () => {
    const { store } = fixture();
    const results = await Promise.all([
      store.saveAudioLanguage(account, "es"),
      store.saveSubtitles(account, subtitlesOn("en")),
      store.saveVersion(account, itemId("i1"), mediaSourceId("a")),
    ]);
    expect(results).toEqual([true, true, true]);
    expect(await store.preferences(account)).toEqual(
      trackPreferences("es", subtitlesOn("en")),
    );
    expect(await store.version(account, itemId("i1"))).toEqual(
      mediaSourceId("a"),
    );
  });

  it("recovers from an unreadable record by writing a fresh one", async () => {
    const { memory, store } = fixture();
    memory.values.set(`stationbreak.tracks.v1.${SERVER}.${USER_A}`, "{oops");
    expect(await store.saveAudioLanguage(account, "fr")).toBe(true);
    expect((await store.preferences(account)).audioLanguage).toBe("fr");
  });
});
