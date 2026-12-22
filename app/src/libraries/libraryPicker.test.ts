import type { Library, MediaServerError } from "@stationbreak/core";
import { MAX_CHOSEN_LIBRARIES } from "../limits";
import {
  canFinish,
  collectionsChange,
  collectionsTomorrow,
  defaultSelection,
  kindLine,
  KIND_LABEL,
  tooManyTicked,
  PICKER_START,
  pickerReduce,
  type PickerAction,
  type PickerState,
} from "./libraryPicker";

const A = "a".repeat(32);
const B = "b".repeat(32);
const C = "c".repeat(32);
const lib = (id: string, kind: Library["kind"]): Library =>
  ({ id, name: `Synthetic ${id.slice(0, 1)}`, kind }) as unknown as Library;
const LIBS = [lib(A, "Movies"), lib(B, "HomeVideos"), lib(C, "TvShows")];
const error: MediaServerError = { kind: "Timeout", causes: [] };

const run = (
  actions: readonly PickerAction[],
  from = PICKER_START,
): PickerState => actions.reduce(pickerReduce, from);
const choosing = () => run([{ kind: "Listed", libraries: LIBS }]);

describe("the library picker's states", () => {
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

  it("a late Listed or ListFailed, after the phase has moved on, changes nothing", () => {
    const s = choosing();
    const ticked = pickerReduce(s, { kind: "Toggle", id: A });
    expect(pickerReduce(ticked, { kind: "Listed", libraries: [] })).toBe(
      ticked,
    );
    expect(pickerReduce(ticked, { kind: "ListFailed", error })).toBe(ticked);
    const saving = pickerReduce(s, { kind: "Done" });
    expect(saving.phase).toBe("Saving");
    expect(pickerReduce(saving, { kind: "Listed", libraries: LIBS })).toBe(
      saving,
    );
    const failed = run([{ kind: "ListFailed", error }]);
    expect(pickerReduce(failed, { kind: "Listed", libraries: LIBS })).toBe(
      failed,
    );
    const none = run([{ kind: "Listed", libraries: [] }]);
    expect(pickerReduce(none, { kind: "ListFailed", error })).toBe(none);
  });

  it("starts Loading, with nothing ticked", () => {
    expect(PICKER_START.phase).toBe("Loading");
    expect(PICKER_START.selected.size).toBe(0);
  });

  it("a listing opens the checklist with every library ticked except home videos", () => {
    const s = choosing();
    expect(s.phase).toBe("Choosing");
    expect(s.selected).toEqual(new Set([A, C]));
    expect(s.libraries).toEqual(LIBS);
  });

  it("a listing with nothing in it is NoLibraries; a failed listing is LoadFailed with its error", () => {
    expect(run([{ kind: "Listed", libraries: [] }]).phase).toBe("NoLibraries");
    const failed = run([{ kind: "ListFailed", error }]);
    expect(failed.phase).toBe("LoadFailed");
    expect(failed.error).toBe(error);
  });

  it("Toggle ticks and unticks only a library the server listed, only while the checklist is editable", () => {
    let s = choosing();
    s = pickerReduce(s, { kind: "Toggle", id: B });
    expect(s.selected).toEqual(new Set([A, B, C]));
    s = pickerReduce(s, { kind: "Toggle", id: A });
    expect(s.selected).toEqual(new Set([B, C]));
    // An id the server did not list cannot be ticked.
    expect(pickerReduce(s, { kind: "Toggle", id: "d".repeat(32) })).toBe(s);
    // Not editable while loading, failed, empty or saving.
    for (const state of [
      PICKER_START,
      run([{ kind: "ListFailed", error }]),
      run([{ kind: "Listed", libraries: [] }]),
      pickerReduce(choosing(), { kind: "Done" }),
    ]) {
      expect(pickerReduce(state, { kind: "Toggle", id: A })).toBe(state);
    }
  });

  it("Done needs something ticked: an empty choice is never finished", () => {
    let s = choosing();
    s = pickerReduce(pickerReduce(s, { kind: "Toggle", id: A }), {
      kind: "Toggle",
      id: C,
    });
    expect(s.selected.size).toBe(0);
    expect(canFinish(s)).toBe(false);
    expect(pickerReduce(s, { kind: "Done" })).toBe(s);
    expect(canFinish(choosing())).toBe(true);
    expect(canFinish(PICKER_START)).toBe(false);
  });

  it("Done moves to Saving, which takes no more Done or Toggle; a failed save is SaveFailed and Done retries it", () => {
    const saving = pickerReduce(choosing(), { kind: "Done" });
    expect(saving.phase).toBe("Saving");
    expect(pickerReduce(saving, { kind: "Done" })).toBe(saving);
    expect(canFinish(saving)).toBe(false);
    const failed = pickerReduce(saving, { kind: "SaveFailed" });
    expect(failed.phase).toBe("SaveFailed");
    // The choice is kept on screen, and Done (which still works) stores it again.
    expect(failed.selected).toEqual(saving.selected);
    expect(canFinish(failed)).toBe(true);
    expect(pickerReduce(failed, { kind: "Done" }).phase).toBe("Saving");
    // A SaveFailed that was not waiting on a save changes nothing.
    expect(pickerReduce(choosing(), { kind: "SaveFailed" }).phase).toBe(
      "Choosing",
    );
  });

  it("Retry asks again only after a failed or empty listing", () => {
    expect(
      pickerReduce(run([{ kind: "ListFailed", error }]), { kind: "Retry" }),
    ).toBe(PICKER_START);
    expect(
      pickerReduce(run([{ kind: "Listed", libraries: [] }]), { kind: "Retry" }),
    ).toBe(PICKER_START);
    const s = choosing();
    expect(pickerReduce(s, { kind: "Retry" })).toBe(s);
  });

  it("more ticked than one lineup is built from: Continue waits until some are cleared", () => {
    const many = Array.from({ length: MAX_CHOSEN_LIBRARIES + 1 }, (_, i) =>
      lib(i.toString(16).padStart(32, "0"), "Movies"),
    );
    const s = run([{ kind: "Listed", libraries: many }]);
    expect(s.selected.size).toBe(MAX_CHOSEN_LIBRARIES + 1);
    expect(tooManyTicked(s)).toBe(true);
    expect(canFinish(s)).toBe(false);
    expect(pickerReduce(s, { kind: "Done" })).toBe(s);
    const fewer = pickerReduce(s, { kind: "Toggle", id: many[0].id });
    expect(tooManyTicked(fewer)).toBe(false);
    expect(canFinish(fewer)).toBe(true);
  });
});

describe("the line under a library's name (Fire LibraryRow)", () => {
  const named = (name: string, kind: Library["kind"]): Library =>
    ({ id: A, name, kind }) as unknown as Library;

  it("is the kind in Fire's words", () => {
    expect(KIND_LABEL).toEqual({
      Movies: "Movies",
      TvShows: "TV shows",
      Mixed: "Mixed content",
      HomeVideos: "Home videos",
      MusicVideos: "Music videos",
    });
    expect(kindLine(named("Films", "TvShows"))).toBe("TV shows");
  });

  it("is left out when the library is named after its kind, whatever the case", () => {
    expect(kindLine(named("Movies", "Movies"))).toBeNull();
    expect(kindLine(named("tv SHOWS", "TvShows"))).toBeNull();
    expect(kindLine(named("Movies", "TvShows"))).toBe("TV shows");
  });
});

// "Use my collections" (Fire LibrariesViewModelTest, "Use my collections" (#94)).
describe("the Use my collections switch", () => {
  const listed = (on: boolean, finalised: boolean) =>
    run([
      {
        kind: "Listed",
        libraries: LIBS,
        collections: { on, finalised },
      },
    ]);
  const toggle: PickerAction = { kind: "ToggleCollections" };

  it("starts from the stored setting, on when there is none, and an unchanged one hands nothing on", () => {
    expect(choosing().collections).toBe(true);
    expect(collectionsChange(choosing())).toBeUndefined();
  });

  it("a returning account with the setting off starts off, and Continue does not turn it on", () => {
    const s = listed(false, false);
    expect(s.collections).toBe(false);
    expect(collectionsChange(s)).toBeUndefined();
  });

  it("a changed switch is handed on with its new value", () => {
    expect(collectionsChange(run([toggle], choosing()))).toBe(false);
    expect(collectionsChange(run([toggle], listed(false, true)))).toBe(true);
  });

  it("a switch toggled back to its start hands nothing on", () => {
    expect(
      collectionsChange(run([toggle, toggle], choosing())),
    ).toBeUndefined();
  });

  it("the tomorrow line is for a finalised lineup with a changed switch only", () => {
    const fresh = run([toggle], choosing());
    expect(collectionsTomorrow(fresh)).toBe(false);
    const again = listed(true, true);
    expect(collectionsTomorrow(again)).toBe(false);
    expect(collectionsTomorrow(run([toggle], again))).toBe(true);
    expect(collectionsTomorrow(run([toggle, toggle], again))).toBe(false);
  });

  it("only moves while the checklist is editable, and is not touched by the other actions", () => {
    expect(run([toggle], PICKER_START)).toBe(PICKER_START);
    const saving = run([{ kind: "Done" }], choosing());
    expect(run([toggle], saving)).toBe(saving);
    const failed = run([{ kind: "SaveFailed" }], saving);
    const flipped = run([toggle], failed);
    expect(flipped.collections).toBe(false);
    expect(flipped.phase).toBe("Choosing");
    expect(run([{ kind: "Toggle", id: A }], flipped).collections).toBe(false);
  });
});
