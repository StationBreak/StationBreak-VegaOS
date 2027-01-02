// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React from "react";
import { act } from "react-test-renderer";
import { StanStand } from "../stan/StanHost";
import { OpeningCovers } from "../stan/openingGate";
import { SetupSlate } from "./SetupSlate";
import { buttons, drawn, mount, preferred, press } from "./testing";
import { WelcomeScreen } from "./WelcomeScreen";

describe("the welcome step", () => {
  it("says what StationBreak needs, in Fire's words, with no step marker", () => {
    const tree = mount(<WelcomeScreen onGetStarted={() => undefined} />);
    const shown = drawn(tree);
    expect(shown).toContain("Welcome to StationBreak");
    expect(shown).toContain("Your library, on the air.");
    expect(shown).toContain(
      "You’ll need your Jellyfin server’s address and an account on it. Not sure? Ask whoever runs your server.",
    );
    expect(shown).not.toContain("Step ");
    act(() => tree.unmount());
  });

  it("stands on The Set's slate, with Stan in its corner", () => {
    const tree = mount(<WelcomeScreen onGetStarted={() => undefined} />);
    expect(tree.root.findByType(SetupSlate).props.stage).toBe("corner");
    expect(tree.root.findAllByType(StanStand)).toHaveLength(1);
    act(() => tree.unmount());
  });

  it("has one button, Get started, and it has the focus", () => {
    const onGetStarted = jest.fn();
    const tree = mount(<WelcomeScreen onGetStarted={onGetStarted} />);
    expect(buttons(tree)).toEqual(["Get started"]);
    expect(preferred(tree)).toEqual(["Get started"]);
    press(tree, "Get started");
    expect(onGetStarted).toHaveBeenCalledTimes(1);
    act(() => tree.unmount());
  });

  it.each([
    [5, "MORNING! LET'S TUNE IN"],
    [11, "MORNING! LET'S TUNE IN"],
    [12, "AFTERNOON! LET'S TUNE IN"],
    [16, "AFTERNOON! LET'S TUNE IN"],
    [17, "EVENING! LET'S TUNE IN"],
    [4, "EVENING! LET'S TUNE IN"],
  ])("Stan greets at hour %i: %s", (hour, line) => {
    const tree = mount(
      <WelcomeScreen onGetStarted={() => undefined} hourOfDay={() => hour} />,
    );
    expect(drawn(tree)).toContain(line);
    act(() => tree.unmount());
  });

  it("Stan waits under the opening, and greets as it hands over", () => {
    const at = (covered: boolean) => (
      <OpeningCovers.Provider value={covered}>
        <WelcomeScreen onGetStarted={() => undefined} hourOfDay={() => 5} />
      </OpeningCovers.Provider>
    );
    const tree = mount(at(true));
    expect(drawn(tree)).not.toContain("MORNING! LET'S TUNE IN");
    act(() => tree.update(at(false)));
    expect(drawn(tree)).toContain("MORNING! LET'S TUNE IN");
    act(() => tree.unmount());
  });
});
