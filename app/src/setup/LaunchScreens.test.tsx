// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React from "react";
import { act } from "react-test-renderer";
import { SetWordmark } from "../set/SetWordmark";
import { StanStand } from "../stan/StanHost";
import { LaunchChecking, LaunchUnavailable } from "./LaunchScreens";
import { SetupSlate } from "./SetupSlate";
import { buttons, drawn, mount, preferred, press } from "./testing";

describe("the launch screens (Fire's LaunchScreen)", () => {
  it("checking is the stacked wordmark and one line, with a busy Stan who says nothing and no sign-off row", () => {
    const tree = mount(<LaunchChecking />);
    const shown = drawn(tree);
    expect(shown).toContain("Checking your server…");
    expect(shown).not.toContain("StationBreak");
    expect(
      tree.root.findAllByType(SetWordmark).map((w) => w.props.layout),
    ).toEqual(["stacked"]);
    expect(tree.root.findByType(StanStand).props.cue).toEqual({
      mood: "busy",
      line: null,
    });
    act(() => tree.unmount());
  });

  it("unavailable says Fire's error and its details line, with Retry focused then Change server; Stan shrugs", () => {
    const onRetry = jest.fn();
    const onChangeServer = jest.fn();
    const tree = mount(
      <LaunchUnavailable
        error={{ kind: "Timeout", causes: [] }}
        onRetry={onRetry}
        onChangeServer={onChangeServer}
      />,
    );
    const shown = drawn(tree);
    expect(shown).toContain("Can’t connect to your server");
    expect(shown).toContain(
      "The server didn’t answer in time. Check that it is turned on and on the same network.",
    );
    expect(shown).toContain("Timed out");
    expect(shown).toContain("CAN'T FIND THE STATION");
    expect(buttons(tree)).toEqual(["Retry", "Change server"]);
    expect(preferred(tree)).toEqual(["Retry"]);
    press(tree, "Retry");
    press(tree, "Change server");
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(onChangeServer).toHaveBeenCalledTimes(1);
    act(() => tree.unmount());
  });

  it("stands unavailable on The Set's slate, with Stan in its corner", () => {
    const tree = mount(
      <LaunchUnavailable
        error={{ kind: "Timeout", causes: [] }}
        onRetry={() => undefined}
        onChangeServer={() => undefined}
      />,
    );
    expect(tree.root.findByType(SetupSlate).props.stage).toBe("corner");
    expect(tree.root.findAllByType(StanStand)).toHaveLength(1);
    act(() => tree.unmount());
  });

  it("leaves Change server out when Family Mode keeps sign-in out of reach", () => {
    const tree = mount(
      <LaunchUnavailable
        error={{ kind: "Timeout", causes: [] }}
        onRetry={() => undefined}
        onChangeServer={null}
      />,
    );
    expect(buttons(tree)).toEqual(["Retry"]);
    act(() => tree.unmount());
  });

  it("says it could not connect when the TV names no cause (#270), not that something unknown went wrong", () => {
    const tree = mount(
      <LaunchUnavailable
        error={{ kind: "Unknown", causes: ["unnamed"] }}
        onRetry={() => undefined}
        onChangeServer={() => undefined}
      />,
    );
    const shown = drawn(tree);
    expect(shown).toContain("This TV couldn’t connect to the server.");
    expect(shown).toContain("Connection failed");
    expect(shown).not.toContain("Unknown error");
    act(() => tree.unmount());
  });
});
