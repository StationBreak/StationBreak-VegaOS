import type { Library } from "@stationbreak/core";
import {
  libraryRows,
  noticeText,
  rowStatusText,
  spokenOf,
  tickText,
  wantedAs,
  type RowsInput,
} from "./libraryRows";

const A = "a".repeat(32);
const B = "b".repeat(32);
const C = "c".repeat(32);
const lib = (id: string, name: string): Library =>
  ({ id, name, kind: "Movies" }) as unknown as Library;
const base: RowsInput = {
  phase: "Listed",
  listed: [lib(A, "Films"), lib(B, "Shows")],
  stored: new Set([A]),
  names: new Map([[C, "Gone"]]),
  wanted: new Map(),
  sending: new Set(),
  adding: new Set(),
};

describe("the Libraries rows (Fire LibrariesRows)", () => {
  it("shows no rows while loading", () => {
    expect(libraryRows({ ...base, phase: "Loading" })).toEqual([]);
  });

  it("lists the server's libraries in its order, ticked as stored", () => {
    expect(libraryRows(base)).toEqual([
      { id: A, name: "Films", ticked: true, pending: false, adding: false },
      { id: B, name: "Shows", ticked: false, pending: false, adding: false },
    ]);
  });

  it("a press shows at once as asked and is pending (saving a tick, removing an untick)", () => {
    const rows = libraryRows({
      ...base,
      wanted: new Map([
        [A, false],
        [B, true],
      ]),
    });
    expect(rows.map((r) => [r.ticked, r.pending])).toEqual([
      [false, true],
      [true, true],
    ]);
    expect(rowStatusText(rows[0])).toBe("Removing…");
    expect(rowStatusText(rows[1])).toBe("Saving…");
  });

  it("a press that is being sent stays pending even when it matches the store", () => {
    const rows = libraryRows({
      ...base,
      wanted: new Map([[A, true]]),
      sending: new Set([A]),
    });
    expect(rows[0]).toMatchObject({ ticked: true, pending: true });
  });

  it("a stored library the server left out follows the listed ones, named from an earlier listing, and stays until its untick is stored", () => {
    const stored = new Set([A, C]);
    expect(libraryRows({ ...base, stored }).map((r) => r.id)).toEqual([
      A,
      B,
      C,
    ]);
    const unticked = libraryRows({
      ...base,
      stored,
      wanted: new Map([[C, false]]),
    });
    expect(unticked[2]).toMatchObject({
      id: C,
      name: "Gone",
      ticked: false,
      pending: true,
    });
  });

  it("left-out libraries are ordered named first, by name without case, then by id", () => {
    const D = "d".repeat(32);
    const E = "e".repeat(32);
    const rows = libraryRows({
      ...base,
      listed: [],
      stored: new Set([E, D, C, A]),
      names: new Map([
        [C, "zeta"],
        [A, "Alpha"],
      ]),
    });
    expect(rows.map((r) => r.id)).toEqual([A, C, D, E]);
  });

  it("when the server cannot be asked it shows the stored ones alone, with the names it has", () => {
    const rows = libraryRows({
      ...base,
      phase: "Unavailable",
      stored: new Set([A, C]),
    });
    expect(rows.map((r) => [r.id, r.name])).toEqual([
      [C, "Gone"],
      [A, null],
    ]);
  });

  it("with no stored choice it shows nothing read-only", () => {
    expect(
      libraryRows({ ...base, phase: "Unavailable", stored: null }),
    ).toEqual([]);
  });
});

describe("the words (Fire LibrariesSpeech, settings_libraries_*)", () => {
  it("speaks a row as its name, then its line when it has one", () => {
    const row = {
      id: A,
      name: "Films",
      ticked: true,
      pending: false,
      adding: false,
    };
    expect(spokenOf(row)).toBe("Films");
    expect(spokenOf({ ...row, pending: true })).toBe("Films, Saving…");
    expect(spokenOf({ ...row, pending: true, adding: true })).toBe(
      "Films, Adding…",
    );
    expect(spokenOf({ ...row, ticked: false, pending: true })).toBe(
      "Films, Removing…",
    );
    expect(spokenOf({ ...row, name: null })).toBe("A library this TV uses");
  });

  it("says Selected or Not ticked", () => {
    const row = {
      id: A,
      name: null,
      ticked: true,
      pending: false,
      adding: false,
    };
    expect(tickText(row)).toBe("Selected");
    expect(tickText({ ...row, ticked: false })).toBe("Not ticked");
  });

  it("has Fire's four notices", () => {
    expect(noticeText("Saved")).toBe("Saved.");
    expect(noticeText("LastLibrary")).toBe("Keep at least one library.");
    expect(noticeText("Failed")).toBe(
      "Couldn’t change your libraries. Try again.",
    );
    expect(noticeText("NotListed")).toBe(
      "The server isn’t showing that library right now.",
    );
  });

  it("wantedAs applies each press to the ticks without changing them", () => {
    const ticks = new Set([A]);
    expect(
      wantedAs(
        ticks,
        new Map([
          [A, false],
          [B, true],
        ]),
      ),
    ).toEqual(new Set([B]));
    expect(ticks).toEqual(new Set([A]));
  });
});
