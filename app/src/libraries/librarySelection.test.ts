import type { Library } from "@stationbreak/core";
import type { KeyValueStore } from "../storage/deviceStore";
import {
  chosenLibraries,
  defaultSelection,
  LIBRARY_SELECTION_KEY,
  LibrarySelectionSetting,
} from "./librarySelection";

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
    expect(await setting.load(SERVER, USER)).toEqual(new Set([A, B]));
    const stored = JSON.parse(
      kv.values.get(LIBRARY_SELECTION_KEY) ?? "{}",
    ) as object;
    expect(Object.keys(stored).sort()).toEqual(["ids", "server", "user", "v"]);
  });

  it("is dropped for another server, or another user: it reads as no selection", async () => {
    const setting = new LibrarySelectionSetting(new Kv());
    await setting.save(SERVER, USER, new Set([A]));
    expect(await setting.load("6".repeat(32), USER)).toBeNull();
    expect(await setting.load(SERVER, "8".repeat(32))).toBeNull();
    // The next choice, for another user, replaces it: one selection is kept.
    await setting.save(SERVER, "8".repeat(32), new Set([B]));
    expect(await setting.load(SERVER, USER)).toBeNull();
    expect(await setting.load(SERVER, "8".repeat(32))).toEqual(new Set([B]));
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
    expect(await new LibrarySelectionSetting(kv).load(SERVER, USER)).toBeNull();
  });

  it("a store that fails reads as no selection and never throws", async () => {
    const kv = new Kv();
    await new LibrarySelectionSetting(kv).save(SERVER, USER, new Set([A]));
    kv.failGet = true;
    expect(await new LibrarySelectionSetting(kv).load(SERVER, USER)).toBeNull();
  });

  it("asking with an id that is not canonical never reads anything", async () => {
    const kv = new Kv();
    const get = jest.spyOn(kv, "getItem");
    expect(await new LibrarySelectionSetting(kv).load("x", USER)).toBeNull();
    expect(get).not.toHaveBeenCalled();
  });
});

describe("the defaults and the intersection", () => {
  it("every library is ticked except home videos (the Fire app's LibraryDefaults)", () => {
    const libraries = [
      lib(A, "Movies"),
      lib(B, "HomeVideos"),
      lib(C, "MusicVideos"),
      lib("d".repeat(32), "TvShows"),
      lib("e".repeat(32), "Mixed"),
    ];
    expect(defaultSelection(libraries)).toEqual(
      new Set([A, C, "d".repeat(32), "e".repeat(32)]),
    );
    expect(defaultSelection([])).toEqual(new Set());
  });

  it("chosenLibraries keeps the listed libraries that are chosen, and ignores the rest", () => {
    const libraries = [lib(A, "Movies"), lib(B, "TvShows")];
    expect(
      chosenLibraries(libraries, new Set([B, C])).map((l) => l.id),
    ).toEqual([B]);
    expect(chosenLibraries(libraries, new Set([C]))).toEqual([]);
    expect(chosenLibraries(libraries, new Set())).toEqual([]);
  });
});
