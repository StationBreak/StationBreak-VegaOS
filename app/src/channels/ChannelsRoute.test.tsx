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
  onReset: () => void;
  onClose: () => void;
  onSelectRow: () => void;
  notice?: string | null;
  readOnly?: boolean;
  choosing?: boolean;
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
  it("a read that takes too long opens on no choices, read-only, and stores nothing", async () => {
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
    expect(screen()?.readOnly).toBe(true);
    expect(screen()?.notice).toBeNull();
    await act(async () => {
      mockScreen?.onSave(ON);
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(write).not.toHaveBeenCalled();
  });

  it("a read that fails is the same as one that takes too long: read-only, and nothing is stored", async () => {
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
    // Still read-only: the refused write adds no save warning under the not-editable line.
    expect(screen()?.readOnly).toBe(true);
    expect(screen()?.notice).toBeNull();
  });

  it("a write that fails says Fire's words, until a row is opened or the next change stores", async () => {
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
    const save = async () => {
      await act(async () => {
        mockScreen?.onSave(ON);
        await jest.advanceTimersByTimeAsync(0);
      });
    };
    await save();
    expect(screen()?.notice).toBe("Couldn't save that change. Try again.");
    expect(screen()?.readOnly).toBe(false);
    act(() => mockScreen?.onSelectRow());
    expect(screen()?.notice).toBeNull();
    await save();
    write.mockResolvedValue(true);
    await save();
    expect(screen()?.notice).toBeNull();
  });

  it("a reset keeps the screen up, choosing, until the new lineup lands, then closes once", async () => {
    let land: (planned: unknown) => void = () => undefined;
    const run = {
      ...RUN,
      timings: {},
      replanAsync: () => new Promise((resolve) => (land = resolve)),
    } as unknown as LineupResult;
    const onDone = jest.fn();
    act(() => {
      tree = create(
        <ChannelsRoute
          run={run}
          store={{
            read: () => Promise.resolve(ON),
            write: () => Promise.resolve(true),
            forget: () => Promise.resolve(true),
          }}
          mustStore={true}
          onDone={onDone}
        />,
      );
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(screen()?.choosing).toBe(false);
    act(() => mockScreen?.onReset());
    expect(screen()?.choosing).toBe(true);
    expect(onDone).not.toHaveBeenCalled();
    await act(async () => {
      land({ lineup: {}, timings: {} });
      await jest.advanceTimersByTimeAsync(0);
    });
    act(() => mockScreen?.onClose());
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledWith(run, null, expect.any(Promise));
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
    expect(screen()?.notice).toBe("Couldn't save that change. Try again.");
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
