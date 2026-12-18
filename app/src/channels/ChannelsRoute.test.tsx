import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import type { LineupResult } from "../data/lineupSource";
import { ChannelsRoute } from "./ChannelsRoute";
import { STORE_CALL_LIMIT_MS, type ChoicesKeeper } from "./choicesWriter";
import type { ViewerChoices } from "./viewerChoices";

// The Channels screen's opening read (#119): one that takes too long must not become the base of a save. Synthetic data.

let mockScreen: {
  choices: ViewerChoices;
  onSave: (choices: ViewerChoices) => void;
  notice?: string | null;
} | null = null;
jest.mock("./ChannelsScreen", () => ({
  ChannelsScreen: (props: typeof mockScreen) => {
    mockScreen = props;
    return null;
  },
}));

const RUN = { lineup: {}, days: [], boundaryMs: 0n } as unknown as LineupResult;
const ON: ViewerChoices = [
  {
    id: "starter:example-one",
    state: "on",
    numberOverride: null,
    optInConfirmed: true,
  },
];

/** The screen's props as the last render gave them (read through a function, so a test's own resets do not narrow them). */
const screen = (): typeof mockScreen => mockScreen;

let tree: ReactTestRenderer | null = null;
beforeEach(() => {
  jest.useFakeTimers();
  mockScreen = null;
});
afterEach(() => {
  act(() => tree?.unmount());
  tree = null;
  jest.useRealTimers();
});

function open(keeper: ChoicesKeeper): void {
  act(() => {
    tree = create(
      <ChannelsRoute
        run={RUN}
        store={keeper}
        mustStore={true}
        onDone={jest.fn()}
      />,
    );
  });
}

describe("ChannelsRoute opening read", () => {
  it("a read that takes too long opens on no choices, says so, and stores nothing", async () => {
    const write = jest.fn(() => Promise.resolve(true));
    open({
      read: () => new Promise<ViewerChoices>(() => undefined),
      write,
      forget: () => Promise.resolve(true),
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(STORE_CALL_LIMIT_MS + 1);
    });
    expect(mockScreen?.choices).toEqual([]);
    expect(screen()?.notice ?? "").toContain("could not be saved");
    await act(async () => {
      mockScreen?.onSave(ON);
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(write).not.toHaveBeenCalled();
  });

  it("a read that fails is the same as one that takes too long: nothing is stored, and the banner says the old choices still apply", async () => {
    const write = jest.fn(() => Promise.resolve(true));
    open({
      read: () => Promise.reject(new Error("synthetic")),
      write,
      forget: () => Promise.resolve(true),
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    await act(async () => {
      mockScreen?.onSave(ON);
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(write).not.toHaveBeenCalled();
    // The refused change is told as not stored, and the banner keeps saying why (it is not replaced by the plain one).
    expect(screen()?.notice ?? "").toContain("still apply");
  });

  it("on a device with no store at all the banner says the change is lost when the app closes, once a change is made", async () => {
    const write = jest.fn(() => Promise.resolve(false));
    open({
      storeMissing: () => true,
      read: () => Promise.reject(new Error("No storage on this device")),
      write,
      forget: () => Promise.resolve(false),
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    await act(async () => {
      mockScreen?.onSave(ON);
      await jest.advanceTimersByTimeAsync(0);
    });
    const shown = screen()?.notice ?? "";
    // A store-less TV keeps the change while the app runs and loses it when it closes (the Fire always saves).
    expect(shown).toContain("will be lost when the app closes");
    expect(shown).not.toContain("could not be saved");
    expect(shown).not.toContain("still apply");
    // The change is tried (nothing is overwritten on a device with no store), and fails there.
    expect(write).toHaveBeenCalledTimes(1);
  });

  it("with no store on the device the screen opens on none, is not refused, and a change lasts until the app ends: a reopened screen has it", async () => {
    const keeper = (): ChoicesKeeper => ({
      scope: "route-memory",
      storeMissing: () => true,
      read: () => Promise.reject(new Error("No storage on this device")),
      write: () => Promise.resolve(false),
      forget: () => Promise.resolve(false),
    });
    open(keeper());
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(mockScreen?.choices).toEqual([]);
    expect(screen()?.notice ?? "").not.toContain("could not be saved");
    await act(async () => {
      mockScreen?.onSave(ON);
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(screen()?.notice ?? "").toContain(
      "Your channel changes will be lost when the app closes.",
    );
    act(() => tree?.unmount());
    mockScreen = null;
    open(keeper());
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(screen()?.choices).toEqual(ON);
  });

  it("the screen is not up until the read has answered, so nothing can be saved before it", async () => {
    open({
      read: () => new Promise<ViewerChoices>(() => undefined),
      write: () => Promise.resolve(true),
      forget: () => Promise.resolve(true),
    });
    expect(mockScreen).toBeNull();
    expect(JSON.stringify(tree?.toJSON())).toContain("Loading channels");
  });

  it("a refusal does not outlive the opening: the next opening, with a good read, stores", async () => {
    const write = jest.fn(() => Promise.resolve(true));
    const keeper = (read: () => Promise<ViewerChoices>): ChoicesKeeper => ({
      read,
      write,
      forget: () => Promise.resolve(true),
    });
    open(keeper(() => Promise.reject(new Error("synthetic"))));
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    act(() => tree?.unmount());
    mockScreen = null;
    open(keeper(() => Promise.resolve([])));
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(screen()?.notice ?? "").not.toContain("could not be saved");
    await act(async () => {
      mockScreen?.onSave(ON);
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(write).toHaveBeenCalledTimes(1);
  });

  it("a read that returns opens on what is stored, with no warning, and stores a change", async () => {
    const write = jest.fn(() => Promise.resolve(true));
    open({
      read: () => Promise.resolve(ON),
      write,
      forget: () => Promise.resolve(true),
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(mockScreen?.choices).toEqual(ON);
    expect(screen()?.notice ?? "").not.toContain("could not be saved");
    await act(async () => {
      mockScreen?.onSave(ON);
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(write).toHaveBeenCalledTimes(1);
  });

  it("paints no ground of its own, loading or loaded: the live picture shows through its hole (#473)", async () => {
    open({
      read: () => Promise.resolve(ON),
      write: () => Promise.resolve(true),
      forget: () => Promise.resolve(true),
    });
    expect(JSON.stringify(tree?.toJSON())).not.toContain("backgroundColor");
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(JSON.stringify(tree?.toJSON())).not.toContain("backgroundColor");
  });
});
