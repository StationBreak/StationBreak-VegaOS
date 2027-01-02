// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The library picker screen: Fire's states and words (libraries_* in strings.xml), the checklist, Continue, Retry, Back.
// Synthetic values only.

import { dpFor } from "../layout/designScale";
import React from "react";
import { BackHandler, Dimensions } from "react-native";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import type {
  Library,
  MediaServerError,
  ServerResult,
} from "@stationbreak/core";
import { MAX_CHOSEN_LIBRARIES } from "../limits";
import { LibrariesScreen, LIBRARIES_TEXT } from "./LibrariesScreen";
import { COLLECTIONS_TEXT } from "./CollectionsRow";
import { TickBox } from "./TickBox";
import { DESIGN_WIDTH } from "../layout/designScale";
import { SET_COLORS } from "../layout/setTheme";
import { TUBES, tubeBounds } from "../set/tubeGeometry";
import type { PickerState } from "./libraryPicker";
import { COLLECTIONS_DEFAULT, type CollectionsStart } from "./collectionsSetup";
import { FIT_CASES, flatStyle, withFit } from "../layout/testing";
import { slateRoom } from "../setup/testing";

const A = "a".repeat(32);
const B = "b".repeat(32);
const C = "c".repeat(32);
const lib = (id: string, name: string, kind: Library["kind"]): Library =>
  ({ id, name, kind }) as unknown as Library;
const LIBS = [
  lib(A, "Films", "Movies"),
  lib(B, "Family", "HomeVideos"),
  lib(C, "Shows", "TvShows"),
];
const ok = (
  libraries: readonly Library[],
): ServerResult<readonly Library[]> => ({
  kind: "ok",
  value: libraries,
});
const fail = (error: MediaServerError): ServerResult<readonly Library[]> => ({
  kind: "failure",
  error,
});

// Every screen is unmounted after its test: the picker's cheer timer (useJustArrived) must not fire after the test environment
// is gone.
const mounted: ReactTestRenderer[] = [];
afterEach(() => {
  for (const tree of mounted.splice(0)) act(() => tree.unmount());
});

function mount(props: {
  list: () => Promise<ServerResult<readonly Library[]>>;
  save?: (ids: ReadonlySet<string>) => Promise<boolean>;
  onFinished?: (
    ids: ReadonlySet<string>,
    collections: boolean | undefined,
  ) => void;
  readCollections?: () => Promise<CollectionsStart>;
  onSessionLost?: (error: MediaServerError) => void;
  onBack?: () => void;
  showStep?: boolean;
  kept?: { current: PickerState | null };
}) {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(
      <LibrariesScreen
        list={props.list}
        save={props.save ?? (() => Promise.resolve(true))}
        readCollections={
          props.readCollections ?? (() => Promise.resolve(COLLECTIONS_DEFAULT))
        }
        onFinished={props.onFinished ?? (() => undefined)}
        onSessionLost={props.onSessionLost ?? (() => undefined)}
        onBack={props.onBack ?? (() => undefined)}
        showStep={props.showStep ?? false}
        kept={props.kept}
      />,
    );
  });
  mounted.push(tree);
  return tree;
}

const settled = () => act(async () => undefined);
const text = (tree: ReactTestRenderer) => JSON.stringify(tree.toJSON());
const rows = (tree: ReactTestRenderer) =>
  tree.root.findAll(
    (n) => n.props.role === "checkbox" && n.props["aria-label"],
  );
const button = (tree: ReactTestRenderer, label: string) =>
  tree.root.find(
    (n) => n.props.role === "button" && n.props["aria-label"] === label,
  );
const press = async (tree: ReactTestRenderer, label: string) => {
  await act(async () => {
    (button(tree, label).props.onPress as () => void)();
  });
};

describe("the library picker screen", () => {
  it("opens on the list as it was left, with no new listing and no second cheer (Fire keeps its ViewModel)", async () => {
    const list = jest.fn(() => Promise.resolve(ok(LIBS)));
    const kept = { current: null };
    const first = mount({ list, kept });
    await settled();
    await act(async () => {
      (rows(first)[0].props.onPress as () => void)();
    });
    const collections = (tree: ReactTestRenderer) =>
      tree.root.find(
        (n) =>
          n.props.role === "switch" &&
          String(n.props["aria-label"]).startsWith(COLLECTIONS_TEXT.label),
      );
    await act(async () => {
      (collections(first).props.onPress as () => void)();
    });
    act(() => mounted.pop()!.unmount());

    const again = mount({ list, kept });
    await settled();
    expect(list).toHaveBeenCalledTimes(1);
    expect(collections(again).props["aria-checked"]).toBe(false);
    expect(rows(again).map((r) => r.props["aria-checked"])).toEqual([
      false,
      false,
      true,
    ]);
    expect(text(again)).not.toContain("YOU'RE IN!");
  });

  it("says Loading until the server answers, with Fire's headline and subtitle", async () => {
    let answer: (r: ServerResult<readonly Library[]>) => void = () => undefined;
    const tree = mount({
      list: () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    });
    expect(text(tree)).toContain(LIBRARIES_TEXT.headline);
    expect(text(tree)).toContain(
      "StationBreak will only use the libraries you choose.",
    );
    expect(text(tree)).toContain("Loading your libraries…");
    expect(rows(tree)).toEqual([]);
    await act(async () => answer(ok(LIBS)));
    expect(text(tree)).not.toContain("Loading your libraries…");
  });

  it("lists every library with its kind, ticked except home videos", async () => {
    const tree = mount({ list: () => Promise.resolve(ok(LIBS)) });
    await settled();
    const found = rows(tree).map((r) => [
      r.props["aria-label"],
      r.props["aria-checked"],
    ]);
    expect(found).toEqual([
      ["Films, Movies", true],
      ["Family, Home videos", false],
      ["Shows, TV shows", true],
    ]);
    expect(text(tree)).toContain(
      "Next, StationBreak builds your channels. This can take a few minutes.",
    );
  });

  it("draws each row as a checkbox (no ASCII), with the kind under the name unless the name is the kind", async () => {
    const tree = mount({
      list: () =>
        Promise.resolve(
          ok([lib(A, "Movies", "Movies"), lib(B, "Family", "HomeVideos")]),
        ),
    });
    await settled();
    expect(text(tree)).not.toContain("[x]");
    expect(text(tree)).not.toContain("[ ]");
    const [named, other] = rows(tree);
    // Ticked: a tick is drawn in the box. Unticked: none.
    expect(named.findAllByType("Path" as never)).toHaveLength(1);
    expect(other.findAllByType("Path" as never)).toHaveLength(0);
    // "Movies" of kind Movies says it once; "Family" has its kind under it.
    expect(named.props["aria-label"]).toBe("Movies");
    expect(text(tree)).toContain("Home videos");
    // One line of text in the row for "Movies" (no kind line), two for "Family" (name, kind).
    const lines = (row: typeof named) =>
      row.findAll((n) => n.type === ("Text" as never)).length;
    expect(lines(named)).toBe(1);
    expect(lines(other)).toBe(2);
  });

  it("shows 'Step 3 of 3' only in a flow that began at Welcome", async () => {
    const list = () => Promise.resolve(ok(LIBS));
    const first = mount({ list, showStep: true });
    const later = mount({ list });
    await settled();
    expect(text(first)).toContain("Step 3 of 3");
    expect(text(later)).not.toContain("Step ");
  });

  it("Continue stores exactly the ticked ids, then goes on with them", async () => {
    const saved: ReadonlySet<string>[] = [];
    const finished: ReadonlySet<string>[] = [];
    const tree = mount({
      list: () => Promise.resolve(ok(LIBS)),
      save: (ids) => {
        saved.push(ids);
        return Promise.resolve(true);
      },
      onFinished: (ids) => finished.push(ids),
    });
    await settled();
    // Tick home videos too, untick the shows.
    await act(async () => {
      (rows(tree)[1].props.onPress as () => void)();
      (rows(tree)[2].props.onPress as () => void)();
    });
    await press(tree, "Continue");
    expect(saved).toHaveLength(1);
    expect(saved[0]).toEqual(new Set([A, B]));
    expect(finished[0]).toEqual(new Set([A, B]));
  });

  describe("the Use my collections switch (Fire LibrariesViewModelTest, #94)", () => {
    const row = (tree: ReactTestRenderer) =>
      tree.root.find(
        (n) =>
          n.props.role === "switch" &&
          String(n.props["aria-label"]).startsWith(COLLECTIONS_TEXT.label),
      );
    const flip = (tree: ReactTestRenderer) =>
      act(async () => {
        (row(tree).props.onPress as () => void)();
      });
    const TOMORROW = "Takes effect tomorrow.";

    it("is a switch row above Continue, on by default, with Fire's words", async () => {
      const tree = mount({ list: () => Promise.resolve(ok(LIBS)) });
      await settled();
      expect(row(tree).props["aria-checked"]).toBe(true);
      // Read with what collections are (Fire merges the row).
      expect(row(tree).props["aria-label"]).toContain(
        "Not sure? Leave this on.",
      );
      const t = text(tree);
      expect(t).toContain("Use my collections");
      expect(t).toContain(
        "Collections are groups of movies or shows you've made on your server. StationBreak can turn them into channels. Not sure? Leave this on.",
      );
      expect(t.indexOf("Use my collections")).toBeLessThan(
        t.indexOf('"Continue"'),
      );
      expect(t.indexOf("Use my collections")).toBeGreaterThan(
        t.indexOf("Shows"),
      );
      expect(t).not.toContain(TOMORROW);
    });

    it("an unchanged switch hands nothing on, also when the account has it off", async () => {
      for (const on of [true, false]) {
        const finished = jest.fn();
        const tree = mount({
          list: () => Promise.resolve(ok(LIBS)),
          readCollections: () => Promise.resolve({ on, finalised: false }),
          onFinished: finished,
        });
        await settled();
        expect(row(tree).props["aria-checked"]).toBe(on);
        await press(tree, "Continue");
        expect(finished).toHaveBeenCalledWith(new Set([A, C]), undefined);
      }
    });

    it("a changed switch is handed on once the choice is stored, with its new value", async () => {
      const order: string[] = [];
      const tree = mount({
        list: () => Promise.resolve(ok(LIBS)),
        save: () => {
          order.push("save");
          return Promise.resolve(true);
        },
        onFinished: (_ids, collections) =>
          order.push(`finished:${collections}`),
      });
      await settled();
      await flip(tree);
      expect(row(tree).props["aria-checked"]).toBe(false);
      await press(tree, "Continue");
      expect(order).toEqual(["save", "finished:false"]);
    });

    it("a switch flipped back to its start hands nothing on", async () => {
      const finished = jest.fn();
      const tree = mount({
        list: () => Promise.resolve(ok(LIBS)),
        onFinished: finished,
      });
      await settled();
      await flip(tree);
      await flip(tree);
      await press(tree, "Continue");
      expect(finished).toHaveBeenCalledWith(expect.anything(), undefined);
    });

    it("says it takes effect tomorrow only for an account that already has a lineup, and only while the switch is changed", async () => {
      const fresh = mount({ list: () => Promise.resolve(ok(LIBS)) });
      await settled();
      await flip(fresh);
      expect(text(fresh)).not.toContain(TOMORROW);

      const again = mount({
        list: () => Promise.resolve(ok(LIBS)),
        readCollections: () => Promise.resolve({ on: true, finalised: true }),
      });
      await settled();
      expect(text(again)).not.toContain(TOMORROW);
      await flip(again);
      expect(text(again)).toContain(TOMORROW);
      await flip(again);
      expect(text(again)).not.toContain(TOMORROW);
    });

    it("a store that fails keeps the switch, and Continue again hands it on", async () => {
      const save = jest.fn<Promise<boolean>, [ReadonlySet<string>]>();
      save.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
      const finished = jest.fn();
      const tree = mount({
        list: () => Promise.resolve(ok(LIBS)),
        save,
        onFinished: finished,
      });
      await settled();
      await flip(tree);
      await press(tree, "Continue");
      expect(finished).not.toHaveBeenCalled();
      expect(row(tree).props["aria-checked"]).toBe(false);
      await press(tree, "Continue");
      expect(finished).toHaveBeenCalledWith(new Set([A, C]), false);
    });

    it("starts from the default when the stored setting cannot be read", async () => {
      const tree = mount({
        list: () => Promise.resolve(ok(LIBS)),
        readCollections: () => Promise.reject(new Error("io")),
      });
      await settled();
      expect(row(tree).props["aria-checked"]).toBe(true);
    });
  });

  it("an empty choice is never stored: the line says to choose one, and Continue does nothing", async () => {
    const save = jest.fn(() => Promise.resolve(true));
    const tree = mount({ list: () => Promise.resolve(ok(LIBS)), save });
    await settled();
    await act(async () => {
      (rows(tree)[0].props.onPress as () => void)();
      (rows(tree)[2].props.onPress as () => void)();
    });
    expect(text(tree)).toContain("Choose at least one library to continue.");
    await press(tree, "Continue");
    expect(save).not.toHaveBeenCalled();
  });

  it("a choice that cannot be stored keeps the checklist, says so, and Continue stores it again", async () => {
    const save = jest.fn<Promise<boolean>, [ReadonlySet<string>]>();
    save.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const onFinished = jest.fn();
    const tree = mount({
      list: () => Promise.resolve(ok(LIBS)),
      save,
      onFinished,
    });
    await settled();
    await press(tree, "Continue");
    expect(text(tree)).toContain(LIBRARIES_TEXT.saveFailed);
    expect(text(tree)).toContain("Settings not saved");
    // Fire's `FocusFollowsPhase`: the focus goes to Continue after a failed save.
    expect(button(tree, "Continue").props.hasTVPreferredFocus).toBe(true);
    expect(rows(tree)).toHaveLength(3);
    expect(onFinished).not.toHaveBeenCalled();
    await press(tree, "Continue");
    expect(save).toHaveBeenCalledTimes(2);
    expect(onFinished).toHaveBeenCalledTimes(1);
  });

  it("the checklist stays while the choice is stored, Continue not greyed, and presses change nothing (Fire `Content`)", async () => {
    let finish: (ok: boolean) => void = () => undefined;
    const save = jest.fn(
      (_ids: ReadonlySet<string>) =>
        new Promise<boolean>((resolve) => (finish = resolve)),
    );
    const tree = mount({ list: () => Promise.resolve(ok(LIBS)), save });
    await settled();
    await press(tree, "Continue");
    expect(rows(tree)).toHaveLength(3);
    expect(button(tree, "Continue").props["aria-disabled"]).toBe(false);
    await act(async () => (rows(tree)[0].props.onPress as () => void)());
    await press(tree, "Continue");
    expect(rows(tree)[0].props["aria-checked"]).toBe(true);
    expect(save).toHaveBeenCalledTimes(1);
    await act(async () => finish(true));
  });

  it("a server with no usable library says so in Fire's words (the product, not the server) with its details line, and Retry asks again", async () => {
    const list = jest
      .fn<Promise<ServerResult<readonly Library[]>>, []>()
      .mockResolvedValueOnce(ok([]))
      .mockResolvedValueOnce(ok(LIBS));
    const tree = mount({ list });
    await settled();
    expect(text(tree)).toContain(
      "This server has no libraries StationBreak can use. Add a movie or TV library in Jellyfin, then choose Retry.",
    );
    expect(text(tree)).toContain("No usable libraries");
    await press(tree, "Retry");
    expect(list).toHaveBeenCalledTimes(2);
    expect(rows(tree)).toHaveLength(3);
  });

  it("a failed listing shows Fire's error and details line, with Retry focused", async () => {
    const list = jest
      .fn<Promise<ServerResult<readonly Library[]>>, []>()
      .mockResolvedValueOnce(fail({ kind: "Timeout", causes: [] }))
      .mockResolvedValueOnce(ok(LIBS));
    const tree = mount({ list });
    await settled();
    expect(text(tree)).toContain(
      "The server didn’t answer in time. Check that it is turned on and on the same network.",
    );
    expect(text(tree)).toContain("Timed out");
    expect(button(tree, "Retry").props.hasTVPreferredFocus).toBe(true);
    expect(rows(tree)).toEqual([]);
    await press(tree, "Retry");
    expect(rows(tree)).toHaveLength(3);
  });

  it.each(["SessionExpired", "ServerMismatch"] as const)(
    "a listing that says %s hands the session over to the caller and shows no checklist",
    async (kind) => {
      const lost = jest.fn();
      const error = { kind, causes: [] } as MediaServerError;
      const tree = mount({
        list: () => Promise.resolve(fail(error)),
        onSessionLost: lost,
      });
      await settled();
      expect(lost).toHaveBeenCalledWith(error);
      expect(rows(tree)).toEqual([]);
    },
  );

  it("Back goes back, except while the choice is being stored", async () => {
    let handler: () => boolean = () => false;
    const spy = jest
      .spyOn(BackHandler, "addEventListener")
      .mockImplementation(((_name: string, h: () => boolean) => {
        handler = h;
        return { remove: () => undefined };
      }) as never);
    try {
      let finishSave: (stored: boolean) => void = () => undefined;
      const onBack = jest.fn();
      const tree = mount({
        list: () => Promise.resolve(ok(LIBS)),
        save: () =>
          new Promise((resolve) => {
            finishSave = resolve;
          }),
        onBack,
      });
      await settled();
      handler();
      expect(onBack).toHaveBeenCalledTimes(1);
      await press(tree, "Continue");
      handler();
      expect(onBack).toHaveBeenCalledTimes(1);
      await act(async () => finishSave(true));
    } finally {
      spy.mockRestore();
    }
  });

  it("more than the cap ticked: the line says to choose fewer, and Continue does nothing", async () => {
    const many = Array.from({ length: MAX_CHOSEN_LIBRARIES + 1 }, (_, i) =>
      lib(i.toString(16).padStart(32, "0"), `Library ${i}`, "Movies"),
    );
    const save = jest.fn(() => Promise.resolve(true));
    const tree = mount({ list: () => Promise.resolve(ok(many)), save });
    await settled();
    expect(text(tree)).toContain(
      "Choose no more than 100 libraries to continue.",
    );
    await press(tree, "Continue");
    expect(save).not.toHaveBeenCalled();
    await act(async () => {
      (rows(tree)[0].props.onPress as () => void)();
    });
    expect(text(tree)).not.toContain("Choose no more than");
    await press(tree, "Continue");
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("keeps its content to the safe area of the slate's opening (5% by default, 1.5% on Edge)", async () => {
    for (const [stored, share] of FIT_CASES) {
      let tree!: ReactTestRenderer;
      await act(async () => {
        tree = create(
          withFit(
            <LibrariesScreen
              list={() => Promise.resolve(ok(LIBS))}
              save={() => Promise.resolve(true)}
              readCollections={() => Promise.resolve(COLLECTIONS_DEFAULT)}
              onFinished={() => undefined}
              onSessionLost={() => undefined}
              onBack={() => undefined}
              showStep={false}
            />,
            stored,
          ),
        );
      });
      const { width } = Dimensions.get("window");
      const bounds = tubeBounds(TUBES.slate);
      const k = width / DESIGN_WIDTH;
      const side = Math.round(bounds.width * k * share);
      const edge = Math.round(bounds.height * k * share);
      expect(slateRoom(tree)).toMatchObject({
        paddingLeft: side,
        // Stan's host (320 dp) and a 24 dp gap, in the window's scale, beyond the safe area on the right.
        paddingRight: side + dpFor(width)(344),
        paddingTop: edge,
        paddingBottom: Math.max(edge, dpFor(width)(24)),
      });
      act(() => tree.unmount());
    }
  });

  it("holds the headline and Continue outside what scrolls, with the rows and the switch inside (Fire `Footer`)", async () => {
    const tree = mount({ list: () => Promise.resolve(ok(LIBS)) });
    await settled();
    const scrolled = tree.root.findAll(
      (n) => n.props.testID === "setup-content",
    )[0];
    const inside = (props: Record<string, unknown>) =>
      scrolled.findAll((n) =>
        Object.entries(props).every(([key, value]) => n.props[key] === value),
      ).length > 0;
    expect(inside({ role: "checkbox" })).toBe(true);
    expect(inside({ testID: "libraries-collections" })).toBe(true);
    expect(inside({ testID: "libraries-continue" })).toBe(false);
    expect(inside({ role: "heading" })).toBe(false);
    expect(
      tree.root.findAll((n) => n.props.testID === "libraries-continue"),
    ).not.toHaveLength(0);
    act(() => tree.unmount());
  });

  it("ticks a box in the set's cream with its mark in the chassis colour, whatever the appearance (Fire)", async () => {
    const tree = mount({ list: () => Promise.resolve(ok(LIBS)) });
    await settled();
    const box = tree.root.findAll((n) => n.type === TickBox)[0];
    expect(
      flatStyle(box.findAll((n) => typeof n.type === "string")[0].props.style),
    ).toMatchObject({
      borderColor: SET_COLORS.dark.textPrimary,
      backgroundColor: SET_COLORS.dark.textPrimary,
    });
    expect(
      box.findAll((n) => n.props.stroke !== undefined)[0].props.stroke,
    ).toBe(SET_COLORS.dark.chassis);
    act(() => tree.unmount());
  });

  describe("Stan", () => {
    afterEach(() => jest.useRealTimers());

    it("stands by while loading, cheers as the list first shows, then asks what to show", async () => {
      jest.useFakeTimers();
      const tree = mount({ list: () => Promise.resolve(ok(LIBS)) });
      expect(text(tree)).toContain("STAND BY…");
      await settled();
      expect(text(tree)).toContain("YOU'RE IN!");
      act(() => {
        jest.advanceTimersByTime(2_000);
      });
      expect(text(tree)).toContain("WHAT ARE WE SHOWING?");
    });

    it("shrugs at a server with nothing on the shelf", async () => {
      const tree = mount({ list: () => Promise.resolve(ok([])) });
      await settled();
      expect(text(tree)).toContain("NOTHING ON THE SHELF");
    });
  });
});
