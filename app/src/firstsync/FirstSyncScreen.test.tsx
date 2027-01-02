// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The first-sync screen against Fire's `FirstSyncScreen`: its phases, copy and Stan cues. Synthetic values only.

import React from "react";
import { AccessibilityInfo } from "react-native";
import { act } from "react-test-renderer";
import type { LoadProgress } from "../data";
import { flatStyle } from "../layout/testing";
import { SetWordmark } from "../set/SetWordmark";
import {
  buttons,
  captureBack,
  drawn,
  mount,
  preferred,
  press,
} from "../setup/testing";
import { FirstSyncScreen } from "./FirstSyncScreen";
import { CHEER_MS, WAITING_FOR_NETWORK_MS } from "./firstSyncPhase";

let mockKey: (event: { eventKeyAction?: number }) => void = () => undefined;
jest.mock("@amazon-devices/react-native-kepler", () => ({
  useTVEventHandler: (handler: typeof mockKey) => {
    mockKey = handler;
  },
}));

// The setup frame's own key hook would take the place of the screen's in the mock above.
jest.mock("../stan/useDoze", () => ({ useDoze: (cue: unknown) => cue }));

const progress = (over: Partial<LoadProgress>): LoadProgress => ({
  phase: "items",
  libraries: 1,
  items: 0,
  itemsTotal: null,
  series: 0,
  collections: 0,
  ...over,
});

const bar = (tree: ReturnType<typeof mount>) =>
  tree.root.find((n) => n.props.role === "progressbar");

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe("the first-sync screen", () => {
  it("stands on the slate over its sign-off row, the stacked wordmark inside, clear of the safe area's sides", () => {
    const tree = mount(<FirstSyncScreen progress={null} />);
    expect(
      tree.root.findAllByType(SetWordmark).map((w) => w.props.layout),
    ).toEqual(["stacked", "horizontal"]);
    const stage = tree.root.find(
      (n) => (n.type as unknown) === "View" && n.props.testID === "setup-slate",
    );
    // The test window is 750 wide: Safe is 5% of it.
    expect(flatStyle(stage.props.style)).toMatchObject({
      flexDirection: "row",
      paddingLeft: Math.round(750 * 0.05),
      paddingRight: Math.round(750 * 0.05),
    });
    act(() => tree.unmount());
  });

  it("starts with 'Getting your library ready', Fire's second line, an empty bar and Stan working", () => {
    const tree = mount(<FirstSyncScreen progress={null} />);
    const shown = drawn(tree);
    expect(shown).toContain("Getting your library ready");
    expect(shown).toContain(
      "This only happens once and can take a few minutes.",
    );
    expect(shown).toContain("Asking your server for your library…");
    expect(shown).toContain("WARMING UP THE CHANNELS");
    expect(bar(tree).props["aria-valuenow"]).toBe(0);
    // Nothing on it takes focus or a key while it syncs.
    expect(preferred(tree)).toEqual([]);
    act(() => tree.unmount());
  });

  it("shows the count and the bar as the library comes in", () => {
    const tree = mount(
      <FirstSyncScreen progress={progress({ items: 200, itemsTotal: 400 })} />,
    );
    expect(drawn(tree)).toContain("200 of 400 programmes");
    expect(bar(tree).props["aria-valuenow"]).toBe(50);
    expect(bar(tree).props["aria-label"]).toBe(
      "Getting your library ready: 200 of 400 programmes",
    );
    act(() => tree.unmount());
  });

  it("says each quarter once the bar reaches it (Fire's announcement): 25, 50, 75, 100 percent, nothing before", () => {
    const said = (items: number) => {
      const tree = mount(
        <FirstSyncScreen progress={progress({ items, itemsTotal: 400 })} />,
      );
      const found = tree.root.findAll(
        (n) => n.props.testID === "first-sync-announce",
      );
      const label =
        found.length === 0 ? null : (found[0].props["aria-label"] as string);
      act(() => tree.unmount());
      return label;
    };
    expect([1, 99, 100, 200, 300, 400].map(said)).toEqual([
      null,
      null,
      "25 percent",
      "50 percent",
      "75 percent",
      "100 percent",
    ]);
  });

  it("counts 'so far' when the server has given no total, with the bar still empty", () => {
    const tree = mount(<FirstSyncScreen progress={progress({ items: 200 })} />);
    expect(drawn(tree)).toContain("200 programmes so far");
    expect(bar(tree).props["aria-valuenow"]).toBe(0);
    act(() => tree.unmount());
  });

  it("the bar never goes back when the next library's total comes in", () => {
    const tree = mount(
      <FirstSyncScreen progress={progress({ items: 400, itemsTotal: 400 })} />,
    );
    expect(bar(tree).props["aria-valuenow"]).toBe(100);
    act(() => {
      tree.update(
        <FirstSyncScreen
          progress={progress({ items: 450, itemsTotal: 1000 })}
        />,
      );
    });
    expect(drawn(tree)).toContain("450 of 1,000 programmes");
    expect(bar(tree).props["aria-valuenow"]).toBe(100);
    act(() => tree.unmount());
  });

  it("says it is waiting for the network when nothing has come for 15 seconds, and goes back when something does", () => {
    const tree = mount(<FirstSyncScreen progress={null} />);
    act(() => {
      jest.advanceTimersByTime(WAITING_FOR_NETWORK_MS - 1);
    });
    expect(drawn(tree)).not.toContain("Waiting for your network…");
    act(() => {
      jest.advanceTimersByTime(1);
    });
    expect(drawn(tree)).toContain("Waiting for your network…");
    expect(drawn(tree)).toContain("NO SIGNAL. STILL TRYING…");
    act(() => {
      tree.update(<FirstSyncScreen progress={progress({ items: 200 })} />);
    });
    expect(drawn(tree)).not.toContain("Waiting for your network…");
    expect(drawn(tree)).toContain("WARMING UP THE CHANNELS");
    act(() => tree.unmount());
  });

  it("starts afresh on Retry: an empty bar and no waiting line (Fire `onRetry`)", () => {
    const tree = mount(
      <FirstSyncScreen progress={progress({ items: 400, itemsTotal: 400 })} />,
    );
    act(() => {
      tree.update(
        <FirstSyncScreen
          progress={null}
          failure={{
            message: "Can't reach your server.",
            details: "Timed out",
            onRetry: jest.fn(),
            signIn: false,
          }}
        />,
      );
    });
    act(() => {
      jest.advanceTimersByTime(WAITING_FOR_NETWORK_MS);
    });
    act(() => {
      tree.update(<FirstSyncScreen progress={null} />);
    });
    expect(bar(tree).props["aria-valuenow"]).toBe(0);
    expect(drawn(tree)).not.toContain("Waiting for your network…");
    act(() => tree.unmount());
  });

  it("builds the channels once the library is in: Fire's line, Stan still working, a bar with no end and no count", () => {
    const tree = mount(
      <FirstSyncScreen
        progress={progress({ phase: "planning", items: 470, itemsTotal: 470 })}
      />,
    );
    const shown = drawn(tree);
    expect(shown).toContain("Building your channels…");
    expect(shown).toContain("BUILDING YOUR CHANNELS");
    expect(shown).not.toContain("programmes");
    expect(bar(tree).props["aria-valuenow"]).toBeUndefined();
    act(() => tree.unmount());
  });

  describe("a failed first load", () => {
    const failure = (over: { signIn?: boolean } = {}) => ({
      message: "Can't reach your server.",
      details: "Timed out",
      onRetry: jest.fn(),
      signIn: false,
      ...over,
    });

    it("says 'Your library isn’t ready yet' with the error, Stan shrugging, and Retry with focus", () => {
      const f = failure();
      const tree = mount(<FirstSyncScreen progress={null} failure={f} />);
      const shown = drawn(tree);
      expect(shown).toContain("Your library isn’t ready yet");
      expect(shown).toContain("Can't reach your server.");
      expect(shown).toContain("Timed out");
      expect(shown).toContain("BIT OF TROUBLE");
      expect(shown).not.toContain("Getting your library ready");
      expect(buttons(tree)).toEqual(["Retry"]);
      expect(preferred(tree)).toEqual(["Retry"]);
      press(tree, "Retry");
      expect(f.onRetry).toHaveBeenCalledTimes(1);
      act(() => tree.unmount());
    });

    it("offers 'Sign in again' instead when the sign-in is refused", () => {
      const f = failure({ signIn: true });
      const tree = mount(<FirstSyncScreen progress={null} failure={f} />);
      expect(buttons(tree)).toEqual(["Sign in again"]);
      press(tree, "Sign in again");
      expect(f.onRetry).toHaveBeenCalledTimes(1);
      act(() => tree.unmount());
    });
  });

  describe("the cheer", () => {
    it("says 'Your library is ready' and 'Tuning in…' with a full bar and Stan cheering, and ends by itself", () => {
      const onCheered = jest.fn();
      const tree = mount(
        <FirstSyncScreen progress={null} cheering onCheered={onCheered} />,
      );
      const shown = drawn(tree);
      expect(shown).toContain("Your library is ready");
      expect(shown).toContain("Tuning in…");
      expect(shown).toContain("WE'RE ON THE AIR!");
      expect(bar(tree).props["aria-valuenow"]).toBe(100);
      expect(preferred(tree)).toEqual(["Your library is ready"]);
      act(() => {
        jest.advanceTimersByTime(CHEER_MS - 1);
      });
      expect(onCheered).not.toHaveBeenCalled();
      act(() => {
        jest.advanceTimersByTime(1);
      });
      expect(onCheered).toHaveBeenCalledTimes(1);
      // How long it ran, for the still held over live TV.
      expect(onCheered).toHaveBeenCalledWith(CHEER_MS);
      act(() => tree.unmount());
    });

    it("with reduce motion reports Fire's still frame, the one it showed", async () => {
      jest
        .spyOn(AccessibilityInfo, "isReduceMotionEnabled")
        .mockResolvedValue(true);
      const onCheered = jest.fn();
      const tree = mount(
        <FirstSyncScreen progress={null} cheering onCheered={onCheered} />,
      );
      await act(async () => undefined);
      act(() => {
        jest.advanceTimersByTime(CHEER_MS);
      });
      expect(onCheered).toHaveBeenCalledWith(3000);
      act(() => tree.unmount());
    });

    it("a key (not its release) skips it once, and the timer then does nothing more", () => {
      const onCheered = jest.fn();
      const tree = mount(
        <FirstSyncScreen progress={null} cheering onCheered={onCheered} />,
      );
      act(() => mockKey({ eventKeyAction: 1 }));
      expect(onCheered).not.toHaveBeenCalled();
      act(() => mockKey({ eventKeyAction: 0 }));
      expect(onCheered).toHaveBeenCalledTimes(1);
      act(() => {
        jest.advanceTimersByTime(CHEER_MS * 2);
      });
      expect(onCheered).toHaveBeenCalledTimes(1);
      act(() => tree.unmount());
    });

    it("Back skips it, on to live TV, and does not leave the app", () => {
      const back = captureBack();
      const onCheered = jest.fn();
      const tree = mount(
        <FirstSyncScreen progress={null} cheering onCheered={onCheered} />,
      );
      expect(back.pressBack()).toBe(true);
      expect(onCheered).toHaveBeenCalledTimes(1);
      act(() => tree.unmount());
      back.restore();
    });

    it("while it syncs a key does nothing and Back stays, as on Fire", () => {
      const back = captureBack();
      const onCheered = jest.fn();
      const tree = mount(
        <FirstSyncScreen progress={null} onCheered={onCheered} />,
      );
      act(() => mockKey({ eventKeyAction: 0 }));
      expect(onCheered).not.toHaveBeenCalled();
      expect(back.pressBack()).toBe(true);
      act(() => tree.unmount());
      expect(back.pressBack()).toBe(false);
      back.restore();
    });

    it("Back stays while the channels build and is the platform's on a failure", () => {
      const back = captureBack();
      const tree = mount(<FirstSyncScreen progress={null} />);
      act(() =>
        tree.update(
          <FirstSyncScreen progress={progress({ phase: "planning" })} />,
        ),
      );
      expect(drawn(tree)).toContain("Building your channels…");
      expect(back.pressBack()).toBe(true);
      act(() =>
        tree.update(
          <FirstSyncScreen
            progress={null}
            failure={{ message: "No.", onRetry: () => {}, signIn: false }}
          />,
        ),
      );
      expect(back.pressBack()).toBe(false);
      act(() => tree.unmount());
      back.restore();
    });
  });
});
