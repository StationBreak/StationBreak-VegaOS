// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// "Signed in as": Fire's words, Continue focused, Back is Continue, only Switch user signs out. Synthetic values only.

import { DESIGN_WIDTH, dpFor } from "../layout/designScale";
import React from "react";
import { BackHandler, Dimensions } from "react-native";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { FIT_CASES, withFit } from "../layout/testing";
import { TUBES, tubeBounds } from "../set/tubeGeometry";
import { slateRoom } from "../setup/testing";
import { SignedInScreen } from "./SignedInScreen";

function mount(
  props: {
    serverName?: string | null;
    userName?: string | null;
    onContinue?: () => void;
    onSwitchUser?: () => void;
  } = {},
) {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(
      <SignedInScreen
        serverName={
          props.serverName === undefined ? "Synthetic" : props.serverName
        }
        userName={props.userName}
        onContinue={props.onContinue ?? (() => undefined)}
        onSwitchUser={props.onSwitchUser ?? (() => undefined)}
      />,
    );
  });
  return tree;
}
const text = (tree: ReactTestRenderer) => JSON.stringify(tree.toJSON());
const button = (tree: ReactTestRenderer, label: string) =>
  tree.root.find(
    (n) => n.props.role === "button" && n.props["aria-label"] === label,
  );
const press = (tree: ReactTestRenderer, label: string) =>
  act(() => {
    (button(tree, label).props.onPress as () => void)();
  });

describe("the Signed in screen", () => {
  it("names the server, never an address, in Fire's words; blank is the plain line", () => {
    expect(text(mount({ serverName: "  Home \n Server " }))).toContain(
      "Signed in to Home Server",
    );
    expect(text(mount({ serverName: "   " }))).toContain("Signed in");
    expect(text(mount({ serverName: "   " }))).not.toContain("Signed in to");
    expect(text(mount({ serverName: null }))).not.toContain("Signed in to");
  });

  it("names who signed in when the name was typed, as Fire; blank is the server line", () => {
    expect(text(mount({ userName: " synthetic \n viewer " }))).toContain(
      "Signed in as synthetic viewer",
    );
    expect(text(mount({ userName: "  " }))).toContain("Signed in to Synthetic");
  });

  it("has Continue (focused) and Switch user", () => {
    const tree = mount();
    expect(button(tree, "Continue").props.hasTVPreferredFocus).toBe(true);
    expect(button(tree, "Switch user").props.hasTVPreferredFocus).toBe(false);
  });

  it("Continue goes on and signs nothing out", () => {
    const onContinue = jest.fn();
    const onSwitchUser = jest.fn();
    const tree = mount({ onContinue, onSwitchUser });
    press(tree, "Continue");
    expect(onContinue).toHaveBeenCalledTimes(1);
    expect(onSwitchUser).not.toHaveBeenCalled();
  });

  it("Back is Continue", () => {
    let handler: () => boolean = () => false;
    const spy = jest
      .spyOn(BackHandler, "addEventListener")
      .mockImplementation(((_n: string, h: () => boolean) => {
        handler = h;
        return { remove: () => undefined };
      }) as never);
    try {
      const onContinue = jest.fn();
      const onSwitchUser = jest.fn();
      mount({ onContinue, onSwitchUser });
      expect(handler()).toBe(true);
      expect(onContinue).toHaveBeenCalledTimes(1);
      expect(onSwitchUser).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });

  it("Switch user says Signing out…, runs once, and holds Continue and Back", () => {
    let handler: () => boolean = () => false;
    const spy = jest
      .spyOn(BackHandler, "addEventListener")
      .mockImplementation(((_n: string, h: () => boolean) => {
        handler = h;
        return { remove: () => undefined };
      }) as never);
    try {
      const onContinue = jest.fn();
      const onSwitchUser = jest.fn();
      const tree = mount({ onContinue, onSwitchUser });
      expect(text(tree)).not.toContain("Signing out…");
      press(tree, "Switch user");
      press(tree, "Switch user");
      expect(onSwitchUser).toHaveBeenCalledTimes(1);
      expect(text(tree)).toContain("Signing out…");
      press(tree, "Continue");
      expect(handler()).toBe(true);
      expect(onContinue).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });

  it("keeps its content to the safe area of the viewer's screen fit", async () => {
    for (const [stored, share] of FIT_CASES) {
      let tree!: ReactTestRenderer;
      await act(async () => {
        tree = create(
          withFit(
            <SignedInScreen
              serverName="Synthetic"
              onContinue={() => undefined}
              onSwitchUser={() => undefined}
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
        // Fire's `TOP_OFFSET`: nothing is pinned here.
        paddingTop: bounds.height * k * 0.1,
        paddingBottom: Math.max(edge, dpFor(width)(24)),
      });
      act(() => tree.unmount());
    }
  });

  it("Stan says he is still here", () => {
    expect(text(mount())).toContain("STILL HERE");
  });
});
