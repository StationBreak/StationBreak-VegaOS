import type { Library } from "@stationbreak/core";
import type { KeyValueStore } from "../storage/deviceStore";
import {
  chosenLibraries,
  LIBRARY_SELECTION_KEY,
  LibrarySelectionSetting,
} from "./librarySelection";
import { MAX_CHOSEN_LIBRARIES } from "../limits";

const mockStore = { present: true };
jest.mock("../storage/deviceStore", () => ({
  hasDeviceStore: () => mockStore.present,
}));

const NONE = { kind: "none" };
const SERVER = "5".repeat(32);
const USER = "7".repeat(32);
const A = "a".repeat(32);
const B = "b".repeat(32);
const C = "c".repeat(32);

class Kv implements KeyValueStore {
  readonly values = new Map<string, string>();
  failGet = false;
  failSet = false;
  async getItem(key: string) {
    if (this.failGet) throw new Error("get");
    return this.values.get(key) ?? null;
  }
  async setItem(key: string, value: string) {
    if (this.failSet) throw new Error("set");
    this.values.set(key, value);
  }
  async removeItem(key: string) {
    this.values.delete(key);
  }
}

const lib = (id: string, kind: Library["kind"]): Library =>
  ({ id, name: `Synthetic ${kind}`, kind }) as unknown as Library;

describe("the library selection setting", () => {
  it("keeps a choice for one server and user and reads it back", async () => {
    const kv = new Kv();
    const setting = new LibrarySelectionSetting(kv);
    expect(await setting.save(SERVER, USER, new Set([A, B]))).toBe(true);
    expect(await setting.load(SERVER, USER)).toEqual({
      kind: "chosen",
      ids: new Set([A, B]),
    });
    const stored = JSON.parse(
      kv.values.get(LIBRARY_SELECTION_KEY) ?? "{}",
    ) as object;
    expect(Object.keys(stored).sort()).toEqual(["ids", "server", "user", "v"]);
  });

  it("is dropped for another server, or another user: it reads as no selection", async () => {
    const setting = new LibrarySelectionSetting(new Kv());
    await setting.save(SERVER, USER, new Set([A]));
    expect(await setting.load("6".repeat(32), USER)).toEqual(NONE);
    expect(await setting.load(SERVER, "8".repeat(32))).toEqual(NONE);
    // The next choice, for another user, replaces it: one selection is kept.
    await setting.save(SERVER, "8".repeat(32), new Set([B]));
    expect(await setting.load(SERVER, USER)).toEqual(NONE);
    expect(await setting.load(SERVER, "8".repeat(32))).toEqual({
      kind: "chosen",
      ids: new Set([B]),
    });
  });

  it("an empty choice is never stored, and a store that fails is a false, never a throw", async () => {
    const kv = new Kv();
    const setting = new LibrarySelectionSetting(kv);
    expect(await setting.save(SERVER, USER, new Set())).toBe(false);
    expect(kv.values.size).toBe(0);
    kv.failSet = true;
    expect(await setting.save(SERVER, USER, new Set([A]))).toBe(false);
  });

  it("only canonical ids are stored: anything else is refused", async () => {
    const setting = new LibrarySelectionSetting(new Kv());
    expect(await setting.save(SERVER, USER, new Set(["not-an-id"]))).toBe(
      false,
    );
    expect(await setting.save("short", USER, new Set([A]))).toBe(false);
    expect(await setting.save(SERVER, "USER", new Set([A]))).toBe(false);
  });

  const good = (over: object = {}) =>
    JSON.stringify({ v: 1, server: SERVER, user: USER, ids: [A], ...over });
  it.each([
    ["nothing stored", null],
    ["not JSON", "{nope"],
    ["null", "null"],
    ["a number", "42"],
    ["another version", good({ v: 2 })],
    ["an extra key", good({ extra: 1 })],
    ["a missing key", JSON.stringify({ v: 1, server: SERVER, ids: [A] })],
    ["ids not an array", good({ ids: "a" })],
    ["no ids", good({ ids: [] })],
    [
      "too many ids",
      good({
        ids: Array.from({ length: 201 }, (_, i) =>
          i.toString(16).padStart(32, "0"),
        ),
      }),
    ],
    ["an id that is not canonical", good({ ids: [A, "ABC"] })],
    ["an id that is not a string", good({ ids: [A, 7] })],
    ["a path in an id", good({ ids: [`${A.slice(0, 20)}/../../x`] })],
  ])("%s fails closed to no selection", async (_name, text) => {
    const kv = new Kv();
    if (text !== null) kv.values.set(LIBRARY_SELECTION_KEY, text);
    expect(await new LibrarySelectionSetting(kv).load(SERVER, USER)).toEqual(
      NONE,
    );
  });

  it("a store that FAILS to read is UNREADABLE, not 'none': the caller must not offer wide defaults over a choice it could not read", async () => {
    const kv = new Kv();
    await new LibrarySelectionSetting(kv).save(SERVER, USER, new Set([A]));
    kv.failGet = true;
    expect(await new LibrarySelectionSetting(kv).load(SERVER, USER)).toEqual({
      kind: "unreadable",
    });
    // Nothing stored, and garbage stored, are still plain "none" (the picker).
    const empty = new Kv();
    expect(await new LibrarySelectionSetting(empty).load(SERVER, USER)).toEqual(
      NONE,
    );
  });

  it("a store that fails to read on a device with NO store at all is noStore: this run only, never a retry prompt", async () => {
    const kv = new Kv();
    kv.failGet = true;
    mockStore.present = false;
    try {
      expect(await new LibrarySelectionSetting(kv).load(SERVER, USER)).toEqual({
        kind: "noStore",
      });
    } finally {
      mockStore.present = true;
    }
  });

  // Jellyfin writes ids as GUIDs in several spellings; the planner normalises them (plannerId), so does the setting.
  it.each([
    [
      "hyphenated",
      "55555555-5555-5555-5555-555555555555",
      "77777777-7777-7777-7777-777777777777",
    ],
    [
      "braced",
      "{55555555-5555-5555-5555-555555555555}",
      "{77777777-7777-7777-7777-777777777777}",
    ],
    ["upper case", "ABCDEFAB".repeat(4), "FEDCBAFE".repeat(4)],
  ])(
    "a %s server and user id is normalised, saved and read back",
    async (_name, server, user) => {
      const kv = new Kv();
      const setting = new LibrarySelectionSetting(kv);
      expect(await setting.save(server, user, new Set([A]))).toBe(true);
      expect(await setting.load(server, user)).toEqual({
        kind: "chosen",
        ids: new Set([A]),
      });
      // The same ids in the canonical spelling find the same selection, and the stored record holds the normalised pair.
      const stored = JSON.parse(
        kv.values.get(LIBRARY_SELECTION_KEY) ?? "{}",
      ) as { server: string; user: string };
      expect(stored.server).toMatch(/^[0-9a-f]{32}$/);
      expect(stored.user).toMatch(/^[0-9a-f]{32}$/);
      expect(await setting.load(stored.server, stored.user)).toEqual({
        kind: "chosen",
        ids: new Set([A]),
      });
    },
  );

  it("an id that is not a GUID at all is no selection and cannot be saved", async () => {
    const setting = new LibrarySelectionSetting(new Kv());
    expect(await setting.save("not a guid", USER, new Set([A]))).toBe(false);
    expect(await setting.load("not a guid", USER)).toEqual(NONE);
  });

  it("at most MAX_CHOSEN_LIBRARIES ids are stored or read back", async () => {
    const kv = new Kv();
    const setting = new LibrarySelectionSetting(kv);
    const ids = (n: number) =>
      new Set(
        Array.from({ length: n }, (_, i) => i.toString(16).padStart(32, "0")),
      );
    expect(await setting.save(SERVER, USER, ids(MAX_CHOSEN_LIBRARIES))).toBe(
      true,
    );
    expect(
      ((await setting.load(SERVER, USER)) as { ids: ReadonlySet<string> }).ids
        .size,
    ).toBe(MAX_CHOSEN_LIBRARIES);
    expect(
      await setting.save(SERVER, USER, ids(MAX_CHOSEN_LIBRARIES + 1)),
    ).toBe(false);
    kv.values.set(
      LIBRARY_SELECTION_KEY,
      JSON.stringify({
        v: 1,
        server: SERVER,
        user: USER,
        ids: [...ids(MAX_CHOSEN_LIBRARIES + 1)],
      }),
    );
    expect(await setting.load(SERVER, USER)).toEqual(NONE);
  });

  it("asking with an id that is not a GUID never reads anything", async () => {
    const kv = new Kv();
    const get = jest.spyOn(kv, "getItem");
    expect(await new LibrarySelectionSetting(kv).load("x", USER)).toEqual(NONE);
    expect(get).not.toHaveBeenCalled();
  });
});

describe("the defaults and the intersection", () => {
  it("chosenLibraries keeps the listed libraries that are chosen, and ignores the rest", () => {
    const libraries = [lib(A, "Movies"), lib(B, "TvShows")];
    expect(
      chosenLibraries(libraries, new Set([B, C])).map((l) => l.id),
    ).toEqual([B]);
    expect(chosenLibraries(libraries, new Set([C]))).toEqual([]);
    expect(chosenLibraries(libraries, new Set())).toEqual([]);
  });
});

describe("clearing the library selection", () => {
  it("forgets the stored choice, so the picker shows next", async () => {
    const kv = new Kv();
    const setting = new LibrarySelectionSetting(kv);
    await setting.save(SERVER, USER, new Set([A]));
    expect(await setting.clear()).toBe(true);
    expect(kv.values.has(LIBRARY_SELECTION_KEY)).toBe(false);
    expect(await setting.load(SERVER, USER)).toEqual(NONE);
  });

  it("says false when the store fails, and never throws", async () => {
    const kv = new Kv();
    kv.removeItem = async () => {
      throw new Error("remove");
    };
    expect(await new LibrarySelectionSetting(kv).clear()).toBe(false);
  });
});
