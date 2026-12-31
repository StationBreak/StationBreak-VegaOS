import React from "react";
import { StepsCancelled } from "@stationbreak/core/src/engine/stepping";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import type { LineupResult } from "../data/lineupSource";
import * as channelEdit from "./channelEdit";
import * as channelsModel from "./channelsModel";
import { BUILDER_WAIT_MS, ChannelsRoute } from "./ChannelsRoute";
import { STORE_CALL_LIMIT_MS, type ChoicesKeeper } from "./choicesWriter";
import type { ViewerChoices } from "./viewerChoices";

// The Channels screen's opening read (#119): one that takes too long must not become the base of a save. Synthetic data.

let mockScreen: {
  choices: ViewerChoices;
  onSave: (choices: ViewerChoices, edit?: unknown) => void;
  onSelectRow: () => void;
  onWatch: (channelId: string) => void;
  onClose: () => void;
  onReset: () => void;
  onHousehold: (on: boolean) => void;
  choosing?: boolean;
  onChoosingFocus?: (focus: string) => void;
  notice?: string | null;
  readOnly?: string | null;
  about?: string | null;
  days?: () => unknown;
  describe?: unknown;
  onEdit(channelId: string): void;
  focus?: string | null;
  ctx?: { lineup: unknown; planned?: unknown };
  library?: { libraryNames?: ReadonlyMap<string, string> | null };
} | null = null;
jest.mock("@shopify/flash-list", () => ({ FlashList: () => null }));
let mockEdit: { onDelete(): void; onBack(): void } | null = null;
jest.mock("./EditChannelScreen", () => ({
  EditChannelScreen: (props: typeof mockEdit) => {
    mockEdit = props;
    return null;
  },
}));
jest.mock("./ChannelsScreen", () => ({
  ChannelsScreen: (props: NonNullable<typeof mockScreen>) => {
    mockScreen = {
      ...props,
      // A test that only needs a save gives no edit: the screen always does.
      onSave: (choices, edit = { kind: "switchOff" }) =>
        props.onSave(choices, edit),
    };
    return null;
  },
}));

const mockNumber = jest.fn((): number | null => null);
const mockReplanned = jest.fn(
  (): Promise<unknown> => new Promise(() => undefined),
);
jest.mock("./replanned", () => ({
  channelAt: jest.requireActual("./replanned").channelAt,
  numberOfChannel: () => mockNumber(),
  replanned: (...args: unknown[]) => mockReplanned(...(args as [])),
}));

const RUN = {
  describe: () => null,
  // A day that ended long ago, and the one the run builds in its place.
  daysAt: () => [{ hidden: null, epochStartMs: 0n, epochEndMs: 1n << 62n }],
  lineup: {
    channels: [
      { id: { value: "starter:example-one" }, state: "on" },
      { id: { value: "starter:example-off" }, state: "userHidden" },
    ],
  },
  days: [{ hidden: null, epochStartMs: 0n, epochEndMs: 1n }],
  boundaryMs: 0n,
} as unknown as LineupResult;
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

function open(
  keeper: ChoicesKeeper,
  props: Partial<React.ComponentProps<typeof ChannelsRoute>> = {},
): void {
  act(() => {
    tree = create(
      <ChannelsRoute
        run={RUN}
        store={keeper}
        mustStore={true}
        onDone={jest.fn()}
        {...props}
      />,
    );
  });
}

describe("ChannelsRoute opening read", () => {
  it("reads the server's library names and hands them to the screen", async () => {
    const libraries = jest.fn(() =>
      Promise.resolve([{ id: "l1", name: "Shows" }]),
    );
    open(
      { read: () => Promise.resolve([]), write: jest.fn(), forget: jest.fn() },
      { libraries, run: { ...RUN, library: {} } as unknown as LineupResult },
    );
    await act(async () => {});
    expect(screen()?.library?.libraryNames).toEqual(new Map([["l1", "Shows"]]));
    expect(libraries).toHaveBeenCalledTimes(1);
  });

  it("opens the list on the row of the channel the live screen is on", async () => {
    const run = {
      ...RUN,
      lineup: {
        channels: [
          { id: { value: "starter:example-one" }, defaultNumber: 3 },
          { id: { value: "starter:example-two" }, defaultNumber: 7 },
        ],
      },
    } as unknown as LineupResult;
    open(
      { read: () => Promise.resolve([]), write: jest.fn(), forget: jest.fn() },
      { run, playing: 7 },
    );
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(screen()?.focus).toBe("starter:example-two");
  });

  it("a read that takes too long says still getting ready, not that the app needs an update, and stores nothing", async () => {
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
    expect(screen()?.readOnly).toBe(
      "Channels are still getting ready. Try again in a moment.",
    );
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
    expect(screen()?.readOnly).toBe(
      "Channels can't be changed on this TV until the app is updated.",
    );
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
    expect(screen()?.readOnly).toBeNull();
    act(() => mockScreen?.onSelectRow());
    expect(screen()?.notice).toBeNull();
    await save();
    write.mockResolvedValue(true);
    await save();
    expect(screen()?.notice).toBeNull();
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

describe("ChannelsRoute from the guide", () => {
  it("judges what is getting ready against the lineup that is playing (#759)", async () => {
    open({
      read: () => Promise.resolve([]),
      write: () => Promise.resolve(true),
      forget: () => Promise.resolve(true),
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(screen()?.ctx?.planned).toBe(RUN.lineup);
  });

  it("hands the asked channel on to the screen", async () => {
    open(
      {
        read: () => Promise.resolve(ON),
        write: () => Promise.resolve(true),
        forget: () => Promise.resolve(true),
      },
      { about: "starter:example-one" },
    );
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(screen()?.about).toBe("starter:example-one");
    // What it holds needs the days and the names.
    expect(screen()?.days?.()).toEqual(RUN.daysAt(0n));
    expect(screen()?.describe).toBe(RUN.describe);
  });
});

describe("ChannelsRoute close", () => {
  it("tells of the replan as it starts, also with Watch, which hands back only once it has landed", async () => {
    const onDone = jest.fn();
    const onReplanning = jest.fn();
    open(
      {
        read: () => Promise.resolve([]),
        write: () => Promise.resolve(true),
        forget: () => Promise.resolve(true),
      },
      { onDone, onReplanning },
    );
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    await act(async () => {
      screen()?.onSave(ON);
      screen()?.onWatch("starter:example-one");
      screen()?.onClose();
    });
    expect(onReplanning).toHaveBeenCalledTimes(1);
    expect(onDone).not.toHaveBeenCalled();
  });

  async function watching(
    change: () => void,
    error: Error,
    channel = "starter:example-one",
  ) {
    mockReplanned.mockImplementationOnce(() => Promise.reject(error));
    const onDone = jest.fn();
    open(
      {
        read: () => Promise.resolve([]),
        write: () => Promise.resolve(true),
        forget: () => Promise.resolve(true),
      },
      { onDone },
    );
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    await act(async () => {
      change();
      screen()?.onWatch(channel);
      screen()?.onClose();
    });
    return onDone;
  }

  it.each([
    ["starter:example-one", 7],
    // Just switched on: the old lineup has nothing on there to tune.
    ["starter:example-off", null],
  ])(
    "a Watch whose replan is rejected after a stored change closes without saying nothing changed (%s)",
    async (channel, watch) => {
      mockNumber.mockReturnValue(7);
      const onDone = await watching(
        () => screen()?.onSave(ON),
        new Error("synthetic"),
        channel,
      );
      mockNumber.mockReturnValue(null);
      expect(onDone.mock.calls).toEqual([[RUN, watch]]);
      expect(screen()?.notice).toBeNull();
    },
  );

  it.each([
    [new Error("synthetic"), "Something went wrong. Nothing was changed."],
    // Superseded by a later close: that one's to answer for.
    [new StepsCancelled(), null],
  ])(
    "a Watch whose switch-only replan is rejected (%s)",
    async (error, line) => {
      const onDone = await watching(() => screen()?.onHousehold(false), error);
      expect(screen()?.notice).toBe(line);
      expect(onDone).not.toHaveBeenCalled();
    },
  );
});

describe("ChannelsRoute reset", () => {
  const keeper: ChoicesKeeper = {
    read: () => Promise.resolve(ON),
    write: () => Promise.resolve(true),
    forget: () => Promise.resolve(true),
  };
  const settle = () =>
    act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
  async function resetting(
    store: ChoicesKeeper = keeper,
    props: Partial<React.ComponentProps<typeof ChannelsRoute>> = {},
  ) {
    const onDone = jest.fn();
    const onReplanning = jest.fn();
    const kept = jest.fn();
    let land: () => void = () => undefined;
    let fail: () => void = () => undefined;
    mockReplanned.mockClear();
    mockReplanned.mockImplementationOnce(
      () =>
        new Promise((resolve, reject) => {
          land = () => resolve({ ...RUN, keep: kept });
          fail = () => reject(new Error("synthetic"));
        }),
    );
    open(store, { ...props, onDone, onReplanning });
    await settle();
    act(() => screen()?.onReset());
    await settle();
    expect(screen()?.choosing).toBe(true);
    expect(onReplanning).toHaveBeenCalledTimes(1);
    expect(onDone).not.toHaveBeenCalled();
    const replanning = (): Promise<unknown> => onReplanning.mock.calls[0][0];
    return { onDone, kept, replanning, land: () => land(), fail: () => fail() };
  }

  const spied = () => {
    const calls: string[] = [];
    return {
      calls,
      store: {
        read: () => {
          calls.push("read");
          return Promise.resolve(ON);
        },
        write: () => {
          calls.push("write");
          return Promise.resolve(true);
        },
        forget: () => {
          calls.push("forget");
          return Promise.resolve(true);
        },
      },
    };
  };

  it("stays on the list when the plan lands, on the Reset row, with nothing to plan on Back", async () => {
    const reset = await resetting();
    const drawn = screen()?.ctx;
    await act(async () => reset.land());
    expect(reset.onDone).not.toHaveBeenCalled();
    expect(screen()?.choosing).toBe(false);
    expect(screen()?.ctx).not.toBe(drawn);
    expect(screen()?.focus).toBe("reset");
    expect(screen()?.choices).toEqual([]);
    act(() => screen()?.onClose());
    expect(reset.onDone.mock.calls).toEqual([[RUN, null]]);
    expect(mockReplanned).toHaveBeenCalledTimes(1);
  });

  it("draws the new list where the focus went while it was choosing", async () => {
    const reset = await resetting(spied().store);
    act(() => screen()?.onChoosingFocus?.("household"));
    await act(async () => reset.land());
    expect(screen()?.focus).toBe("household");
  });

  it("leaves where the list reopens as it was when the reset is rejected", async () => {
    const reset = await resetting(spied().store);
    act(() => screen()?.onChoosingFocus?.("household"));
    await act(async () => reset.fail());
    await settle();
    expect(screen()?.focus).toBeNull();
  });

  it("forgets only once the plan is accepted, then keeps the new lineup", async () => {
    const { calls, store } = spied();
    const reset = await resetting(store);
    expect(calls).toEqual(["read"]);
    reset.kept.mockImplementation(() => calls.push("keep"));
    await act(async () => reset.land());
    await settle();
    expect(calls).toEqual(["read", "forget", "keep"]);
  });

  it("a rejected plan keeps the screen up with Fire's words, nothing forgotten; Back takes the line down, then closes", async () => {
    const { calls, store } = spied();
    const reset = await resetting(store);
    await act(async () => reset.fail());
    await settle();
    expect(screen()?.notice).toBe("Something went wrong. Nothing was changed.");
    expect(screen()?.choosing).toBe(false);
    expect(calls).toEqual(["read"]);
    act(() => screen()?.onClose());
    expect(screen()?.notice).toBeNull();
    expect(reset.onDone).not.toHaveBeenCalled();
    act(() => screen()?.onClose());
    expect(reset.onDone.mock.calls).toEqual([[RUN, null]]);
    expect(mockReplanned).toHaveBeenCalledTimes(1);
  });

  it("closed from outside after a rejected plan, it closes at once", async () => {
    const leaveRef: { current: (() => void) | null } = { current: null };
    const reset = await resetting(spied().store, { leaveRef });
    await act(async () => reset.fail());
    await settle();
    act(() => leaveRef.current?.());
    expect(reset.onDone.mock.calls).toEqual([[RUN, null]]);
  });

  it("opening a row takes the rejected plan's line down", async () => {
    const reset = await resetting();
    await act(async () => reset.fail());
    expect(screen()?.notice).toBe("Something went wrong. Nothing was changed.");
    act(() => screen()?.onSelectRow());
    expect(screen()?.notice).toBeNull();
  });

  it("a reset that cannot be forgotten stays up with the save line, keeps nothing and changes no lineup", async () => {
    const { store } = spied();
    const reset = await resetting({
      ...store,
      forget: () => Promise.resolve(false),
    });
    await act(async () => reset.land());
    await settle();
    expect(screen()?.notice).toBe("Couldn't save that change. Try again.");
    expect(screen()?.choosing).toBe(false);
    expect(reset.kept).not.toHaveBeenCalled();
    expect(reset.onDone).not.toHaveBeenCalled();
    await expect(reset.replanning()).rejects.toThrow("not saved");
  });

  it("stays up until the forget has settled", async () => {
    let forgotten: (ok: boolean) => void = () => undefined;
    const reset = await resetting({
      ...keeper,
      forget: () => new Promise<boolean>((resolve) => (forgotten = resolve)),
    });
    await act(async () => reset.land());
    await settle();
    expect(reset.onDone).not.toHaveBeenCalled();
    expect(reset.kept).not.toHaveBeenCalled();
    await act(async () => forgotten(true));
    await settle();
    expect(reset.kept).toHaveBeenCalledTimes(1);
    expect(screen()?.choosing).toBe(false);
  });

  it.each(["Back", "unmount"])(
    "a plan rejected after %s forgets nothing",
    async (how) => {
      const { calls, store } = spied();
      const reset = await resetting(store);
      if (how === "Back") act(() => screen()?.onClose());
      act(() => tree?.unmount());
      tree = null;
      await act(async () => reset.fail());
      await settle();
      expect(calls).toEqual(["read"]);
    },
  );

  it("a screen reopened before the plan lands reads after it, so its changes come after the reset", async () => {
    const { calls, store } = spied();
    const reset = await resetting(store);
    act(() => screen()?.onClose());
    act(() => tree?.unmount());
    mockScreen = null;
    open(store);
    // Longer than a store call may take: the plan is not one.
    await act(async () => {
      await jest.advanceTimersByTimeAsync(STORE_CALL_LIMIT_MS + 1);
    });
    expect(screen()).toBeNull();
    await act(async () => reset.land());
    await settle();
    await act(async () => {
      screen()?.onSave(ON);
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(calls).toEqual(["read", "forget", "read", "write"]);
  });

  it("Back meanwhile closes at once, without planning twice or closing again", async () => {
    const reset = await resetting();
    act(() => screen()?.onClose());
    expect(reset.onDone.mock.calls).toEqual([[RUN, null]]);
    await act(async () => reset.land());
    expect(reset.onDone).toHaveBeenCalledTimes(1);
    expect(mockReplanned).toHaveBeenCalledTimes(1);
  });

  it("a screen taken away meanwhile closes nothing", async () => {
    const reset = await resetting();
    act(() => tree?.unmount());
    tree = null;
    await act(async () => reset.land());
    expect(reset.onDone).not.toHaveBeenCalled();
  });
});

describe("ChannelsRoute over a run that stores its lineup (run.edit)", () => {
  const change = { kind: "switchOff", id: { value: "starter:example-one" } };
  async function openStored(edit: jest.Mock) {
    const store = {
      read: jest.fn(() => Promise.resolve(ON)),
      write: jest.fn(() => Promise.resolve(true)),
      forget: jest.fn(() => Promise.resolve(true)),
    };
    const run = { ...RUN, edit } as unknown as LineupResult;
    open(store, { run });
    await settle();
    return { store, run };
  }
  const settle = () =>
    act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });

  beforeEach(() => mockReplanned.mockClear());

  it("saves each change with edit, leaves the choices alone, and plans from the stored lineup on close", async () => {
    const edit = jest.fn(() => Promise.resolve({ kind: "saved" }));
    const { store, run } = await openStored(edit);
    await act(async () => {
      screen()?.onSave(ON, change);
      screen()?.onClose();
    });
    await settle();
    expect(edit).toHaveBeenCalledWith(change, expect.any(BigInt));
    expect(mockReplanned).toHaveBeenCalledWith(
      run,
      null,
      expect.any(BigInt),
      undefined,
      false,
    );
    expect(store.read).not.toHaveBeenCalled();
    expect(store.write).not.toHaveBeenCalled();
  });

  it("closed from outside, it plans a saved change and hands the screen back", async () => {
    const edit = jest.fn(() => Promise.resolve({ kind: "saved" }));
    await openStored(edit);
    const onDone = jest.fn();
    const leaveRef: { current: (() => void) | null } = { current: null };
    act(() => tree?.unmount());
    open(
      {
        read: () => Promise.resolve(ON),
        write: () => Promise.resolve(true),
        forget: () => Promise.resolve(true),
      },
      { run: { ...RUN, edit } as unknown as LineupResult, onDone, leaveRef },
    );
    await settle();
    await act(async () => screen()?.onSave(ON, change));
    await settle();
    await act(async () => leaveRef.current?.());
    expect(mockReplanned).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledWith(expect.anything(), null);
  });

  it("closed from outside with a save still out, it plans once that save is in", async () => {
    const spies = [
      jest
        .spyOn(channelEdit, "draftEdit")
        .mockReturnValue({ tier: null } as never),
      jest
        .spyOn(channelEdit, "deletePlan")
        .mockReturnValue({ kind: "edit", edit: change } as never),
      jest.spyOn(channelsModel, "rowsOf").mockReturnValue([]),
    ];
    let saveIn: (outcome: unknown) => void = () => undefined;
    const edit = jest.fn(() => new Promise((resolve) => (saveIn = resolve)));
    const onDone = jest.fn();
    const leaveRef: { current: (() => void) | null } = { current: null };
    open(
      {
        read: () => Promise.resolve(ON),
        write: () => Promise.resolve(true),
        forget: () => Promise.resolve(true),
      },
      { run: { ...RUN, edit } as unknown as LineupResult, onDone, leaveRef },
    );
    await settle();
    await act(async () => screen()?.onEdit(change.id.value));
    await settle();
    await act(async () => mockEdit?.onDelete());
    await act(async () => leaveRef.current?.());
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(mockReplanned).not.toHaveBeenCalled();
    // The app takes the screen away once it has closed.
    act(() => tree?.unmount());
    await act(async () => saveIn({ kind: "saved", lineup: RUN.lineup }));
    await settle();
    expect(mockReplanned).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledTimes(1);
    spies.forEach((spy) => spy.mockRestore());
  });

  it.each(["lands", "is rejected"])(
    "a Watch from a screen reopened before the replan %s does not tune by the old lineup (#759)",
    async (outcome) => {
      const edit = jest.fn(() =>
        Promise.resolve({ kind: "saved", lineup: RUN.lineup }),
      );
      const { store, run } = await openStored(edit);
      await act(async () => {
        screen()?.onSave(ON, change);
        screen()?.onClose();
      });
      await settle();
      act(() => tree?.unmount());
      const onDone = jest.fn();
      open(store, { run, onDone });
      await settle();
      mockReplanned.mockClear();
      const planned = { ...run };
      mockReplanned.mockImplementationOnce(() =>
        outcome === "lands"
          ? Promise.resolve(planned)
          : Promise.reject(new Error("no plan")),
      );
      await act(async () => {
        screen()?.onWatch(change.id.value);
        screen()?.onClose();
      });
      await settle();
      expect(mockReplanned).toHaveBeenCalledTimes(1);
      expect(onDone).toHaveBeenCalledTimes(1);
      // A failed plan tunes what the old lineup has on.
      expect(onDone.mock.calls[0][0]).toBe(outcome === "lands" ? planned : run);
    },
  );

  it("says channels are still getting ready when the change before it takes long, then opens", async () => {
    let saveIn: (outcome: unknown) => void = () => undefined;
    const edit = jest.fn(() => new Promise((resolve) => (saveIn = resolve)));
    const { store, run } = await openStored(edit);
    await act(async () => screen()?.onSave(ON, change));
    act(() => tree?.unmount());
    mockScreen = null;
    open(store, { run });
    const said = () => JSON.stringify(tree?.toJSON());
    await act(async () => {
      await jest.advanceTimersByTimeAsync(BUILDER_WAIT_MS - 1);
    });
    expect(said()).toContain("Loading channels...");
    await act(async () => {
      await jest.advanceTimersByTimeAsync(1);
    });
    expect(said()).toContain("Channels are still getting ready.");
    await act(async () => saveIn({ kind: "saved", lineup: RUN.lineup }));
    await settle();
    expect(screen()).not.toBeNull();
  });

  it("tells the replan which channels were switched on", async () => {
    await openStored(jest.fn(() => Promise.resolve({ kind: "saved" })));
    const onReplanning = jest.fn();
    act(() => tree?.unmount());
    open(
      {
        read: () => Promise.resolve(ON),
        write: () => Promise.resolve(true),
        forget: () => Promise.resolve(true),
      },
      {
        run: {
          ...RUN,
          edit: () => Promise.resolve({ kind: "saved" }),
        } as unknown as LineupResult,
        onReplanning,
      },
    );
    await settle();
    await act(async () => {
      screen()?.onSave(ON, { kind: "switchOn", id: change.id });
      screen()?.onClose();
    });
    await settle();
    expect([...onReplanning.mock.calls[0][1]]).toEqual([change.id.value]);
    // A reset is told of none, and leaves the replan still out its own.
    // It lands at once, so later changes are not held behind it.
    mockReplanned.mockImplementationOnce(() => Promise.resolve(RUN));
    await act(async () => screen()?.onReset());
    expect([...onReplanning.mock.calls[0][1]]).toEqual([change.id.value]);
    expect([...onReplanning.mock.calls[1][1]]).toEqual([]);
  });

  it("says a change that was not saved", async () => {
    await openStored(jest.fn(() => Promise.resolve({ kind: "failed" })));
    await act(async () => screen()?.onSave(ON, change));
    await settle();
    expect(screen()?.notice).toBe("Couldn't save that change. Try again.");
  });

  it("draws the list again from the stored lineup once a failed change and those after it are in", async () => {
    const outcomes: ((outcome: object) => void)[] = [];
    await openStored(
      jest.fn(() => new Promise((resolve) => outcomes.push(resolve))),
    );
    await act(async () => {
      screen()?.onSave(ON, change);
      screen()?.onSave(ON, change);
    });
    const drawn = screen()?.ctx;
    await act(async () => outcomes[0]({ kind: "failed" }));
    await settle();
    expect(screen()?.ctx).toBe(drawn);
    await act(async () => outcomes[1]({ kind: "saved", lineup: RUN.lineup }));
    await settle();
    expect(screen()?.ctx).not.toBe(drawn);
    expect(screen()?.focus).toBe(change.id.value);
  });

  it("says a channel that could not be opened, not that a change was not saved", async () => {
    await openStored(jest.fn());
    await act(async () => screen()?.onEdit(change.id.value));
    await settle();
    expect(screen()?.notice).toBe(
      "Couldn't open that channel. Nothing was changed.",
    );
    act(() => screen()?.onSelectRow());
    expect(screen()?.notice).toBeNull();
  });

  let spies: jest.SpyInstance[] = [];
  afterEach(() => spies.splice(0).forEach((spy) => spy.mockRestore()));

  it("comes back from a delete on the row that takes the channel's place (Fire)", async () => {
    spies = [
      jest
        .spyOn(channelEdit, "draftEdit")
        .mockReturnValue({ tier: null } as never),
      jest
        .spyOn(channelEdit, "deletePlan")
        .mockReturnValue({ kind: "edit", edit: change } as never),
      jest
        .spyOn(channelsModel, "rowsOf")
        .mockReturnValue([
          { id: change.id.value },
          { id: "starter:example-off" },
        ] as never),
    ];
    await openStored(
      jest.fn(() => Promise.resolve({ kind: "saved", lineup: RUN.lineup })),
    );
    await act(async () => screen()?.onEdit(change.id.value));
    await settle();
    await act(async () => mockEdit?.onDelete());
    await settle();
    expect(screen()?.focus).toBe("starter:example-off");
  });

  it("keeps a channel that could not be deleted, and Back returns to it", async () => {
    spies = [
      jest
        .spyOn(channelEdit, "draftEdit")
        .mockReturnValue({ tier: null } as never),
      jest
        .spyOn(channelEdit, "deletePlan")
        .mockReturnValue({ kind: "edit", edit: change } as never),
      jest
        .spyOn(channelsModel, "rowsOf")
        .mockReturnValue([
          { id: change.id.value },
          { id: "starter:example-off" },
        ] as never),
    ];
    await openStored(jest.fn(() => Promise.resolve({ kind: "failed" })));
    await act(async () => screen()?.onEdit(change.id.value));
    await settle();
    await act(async () => mockEdit?.onDelete());
    await settle();
    await act(async () => mockEdit?.onBack());
    await settle();
    expect(screen()?.focus).toBe(change.id.value);
  });

  it("resets the stored lineup with no forget, and says one that cannot be stored", async () => {
    mockReplanned.mockImplementationOnce(() =>
      Promise.reject(new Error("synthetic")),
    );
    const { store, run } = await openStored(jest.fn());
    await act(async () => screen()?.onReset());
    await settle();
    expect(mockReplanned).toHaveBeenCalledWith(
      run,
      null,
      expect.any(BigInt),
      undefined,
      true,
    );
    expect(store.forget).not.toHaveBeenCalled();
    expect(screen()?.notice).toBe("Couldn't save that change. Try again.");
  });

  it("holds the next edit, the replan and a newly opened screen until the edit before is in, then opens on what was saved", async () => {
    const lineup = { channels: [] };
    let land = () => {};
    const edit = jest
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            land = () => resolve({ kind: "saved", lineup });
          }),
      )
      .mockImplementation(() => Promise.resolve({ kind: "saved", lineup }));
    const { store, run } = await openStored(edit);
    await act(async () => {
      screen()?.onSave(ON, change);
      screen()?.onSave(ON, change);
      screen()?.onClose();
    });
    act(() => tree?.unmount());
    mockScreen = null;
    open(store, { run });
    await settle();
    expect(edit).toHaveBeenCalledTimes(1);
    expect(mockReplanned).not.toHaveBeenCalled();
    expect(screen()).toBeNull();
    await act(async () => land());
    await settle();
    expect(edit).toHaveBeenCalledTimes(2);
    expect(mockReplanned).toHaveBeenCalledTimes(1);
    expect(screen()?.ctx?.lineup).toBe(lineup);
  });

  it("stays up once a reset of the stored lineup is made", async () => {
    mockReplanned.mockImplementationOnce(() =>
      Promise.resolve({ lineup: { channels: [] } }),
    );
    const onDone = jest.fn();
    const run = { ...RUN, edit: jest.fn() } as unknown as LineupResult;
    open(
      {
        read: () => Promise.resolve(ON),
        write: () => Promise.resolve(true),
        forget: () => Promise.resolve(true),
      },
      { run, onDone },
    );
    await settle();
    await act(async () => screen()?.onReset());
    await settle();
    expect(onDone).not.toHaveBeenCalled();
    expect(screen()?.choosing).toBe(false);
  });

  it("carries a turned collections switch into a later screen's replan, which supersedes the first", async () => {
    mockReplanned.mockImplementation(() => new Promise(() => undefined));
    const { store, run } = await openStored(jest.fn());
    await act(async () => {
      screen()?.onHousehold(false);
      screen()?.onClose();
    });
    act(() => tree?.unmount());
    mockScreen = null;
    open(store, { run });
    await settle();
    expect(screen()?.ctx?.lineup).toMatchObject({ useMyCollections: false });
    mockReplanned.mockClear();
    await act(async () => screen()?.onClose());
    await settle();
    // Nothing changed on this one, so the first replan stands.
    expect(mockReplanned).not.toHaveBeenCalled();
    act(() => tree?.unmount());
    open(store, { run });
    await settle();
    await act(async () => {
      screen()?.onSave(ON, change);
      screen()?.onClose();
    });
    await settle();
    expect(mockReplanned).toHaveBeenCalledWith(
      run,
      null,
      expect.any(BigInt),
      false,
      false,
    );
  });

  it("forgets a switch whose replan was rejected with the screen up", async () => {
    mockReplanned.mockImplementationOnce(() =>
      Promise.reject(new Error("synthetic")),
    );
    const { store, run } = await openStored(jest.fn());
    await act(async () => {
      screen()?.onHousehold(false);
      screen()?.onWatch("starter:example-one");
      screen()?.onClose();
    });
    await settle();
    act(() => tree?.unmount());
    mockScreen = null;
    open(store, { run });
    await settle();
    expect(screen()?.ctx?.lineup).not.toMatchObject({
      useMyCollections: false,
    });
  });
});

describe("a change applied as it is made (Fire plans at the switch)", () => {
  const PLAN = { ...RUN, boundaryMs: 1n } as unknown as LineupResult;
  const on = {
    kind: "switchOn",
    id: { value: "starter:example-off" },
  } as never;
  const edit: NonNullable<LineupResult["edit"]> = () =>
    Promise.resolve({ kind: "saved", lineup: RUN.lineup });

  async function openWith(save: LineupResult["edit"] | null = edit) {
    const lands: (() => void)[] = [];
    mockReplanned.mockClear();
    mockReplanned.mockImplementation(
      () => new Promise((resolve) => lands.push(() => resolve(PLAN))),
    );
    const onReplanning = jest.fn();
    const onDone = jest.fn();
    const run = (save === null ? RUN : { ...RUN, edit: save }) as LineupResult;
    const store = {
      read: () => Promise.resolve(ON),
      write: () => Promise.resolve(true),
      forget: () => Promise.resolve(true),
    };
    open(store, { run, onReplanning, onDone });
    const flush = () =>
      act(async () => {
        await jest.advanceTimersByTimeAsync(0);
      });
    await flush();
    const swap = (next: LineupResult) =>
      act(() => {
        tree?.update(
          <ChannelsRoute
            run={next}
            store={store}
            mustStore={true}
            onDone={onDone}
            onReplanning={onReplanning}
          />,
        );
      });
    const change = async () => {
      await act(async () => screen()?.onSave(ON, on));
      await flush();
    };
    return { lands, onReplanning, onDone, run, flush, swap, change };
  }
  afterEach(() =>
    mockReplanned.mockImplementation(() => new Promise(() => undefined)),
  );

  it("plans with the screen up, and Back hands that plan on without planning again", async () => {
    const { onReplanning, onDone, run, change } = await openWith();
    await change();
    expect(onReplanning).toHaveBeenCalledTimes(1);
    expect([...onReplanning.mock.calls[0][1]]).toEqual(["starter:example-off"]);
    expect(onDone).not.toHaveBeenCalled();
    await act(async () => screen()?.onClose());
    expect(onDone).toHaveBeenCalledWith(run, null);
    expect(onReplanning).toHaveBeenCalledTimes(1);
    expect(mockReplanned).toHaveBeenCalledTimes(1);
  });

  it("has nothing left to plan once the lineup under it has taken the change", async () => {
    const { lands, onDone, flush, swap, change } = await openWith();
    await change();
    await act(async () => lands[0]());
    await flush();
    swap(PLAN);
    await act(async () => screen()?.onClose());
    expect(onDone).toHaveBeenCalledWith(PLAN, null);
    expect(mockReplanned).toHaveBeenCalledTimes(1);
  });

  it("plans a change to the viewer's choices, and the household switch, the same way", async () => {
    const demo = await openWith(null);
    await demo.change();
    expect(demo.onReplanning).toHaveBeenCalledTimes(1);
    await act(async () => screen()?.onHousehold(true));
    await demo.flush();
    expect(demo.onReplanning).toHaveBeenCalledTimes(2);
  });

  it("plans again what was saved when a later change is not", async () => {
    const save = jest.fn(edit);
    const { onReplanning, change } = await openWith(save);
    await change();
    save.mockImplementationOnce(() =>
      Promise.resolve({ kind: "failed" as const }),
    );
    await change();
    expect(onReplanning).toHaveBeenCalledTimes(2);
  });

  it("stays open for a change made while a Watch waits for its plan", async () => {
    const { lands, onDone, flush, change } = await openWith();
    await change();
    await act(async () => {
      screen()?.onWatch("starter:example-one");
      screen()?.onClose();
    });
    await change();
    await act(async () => lands.forEach((land) => land()));
    await flush();
    expect(onDone).not.toHaveBeenCalled();
    await act(async () => screen()?.onClose());
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("never puts up a plan asked for before a later change", async () => {
    const { lands, onReplanning, flush, change } = await openWith();
    await change();
    const first = onReplanning.mock.calls[0][0] as Promise<unknown>;
    const failed = jest.fn();
    first.catch(failed);
    await change();
    await act(async () => lands[0]());
    await flush();
    expect(failed).toHaveBeenCalledTimes(1);
    expect(onReplanning).toHaveBeenCalledTimes(2);
  });

  it("plans again on Back when the plan made at the switch failed", async () => {
    const { onReplanning, flush, change } = await openWith();
    mockReplanned.mockImplementationOnce(() =>
      Promise.reject(new Error("synthetic")),
    );
    onReplanning.mockImplementation((next: Promise<unknown>) =>
      next.catch(() => undefined),
    );
    await change();
    await act(async () => screen()?.onClose());
    await flush();
    expect(mockReplanned).toHaveBeenCalledTimes(2);
    expect(onReplanning).toHaveBeenCalledTimes(2);
  });

  it("plans a channel deleted in the builder with the screen up", async () => {
    const spies = [
      jest
        .spyOn(channelEdit, "draftEdit")
        .mockReturnValue({ tier: null } as never),
      jest
        .spyOn(channelEdit, "deletePlan")
        .mockReturnValue({ kind: "edit", edit: on } as never),
      jest.spyOn(channelsModel, "rowsOf").mockReturnValue([]),
    ];
    const { onReplanning, onDone, flush } = await openWith();
    await act(async () => screen()?.onEdit("starter:example-one"));
    await flush();
    await act(async () => mockEdit?.onDelete());
    await flush();
    expect(onReplanning).toHaveBeenCalledTimes(1);
    expect(onDone).not.toHaveBeenCalled();
    spies.forEach((spy) => spy.mockRestore());
  });
});
