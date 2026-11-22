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
    expect(JSON.stringify(tree?.toJSON())).toContain("could not be saved");
    await act(async () => {
      mockScreen?.onSave(ON);
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(write).not.toHaveBeenCalled();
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
    expect(JSON.stringify(tree?.toJSON())).not.toContain("could not be saved");
    await act(async () => {
      mockScreen?.onSave(ON);
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(write).toHaveBeenCalledTimes(1);
  });
});
