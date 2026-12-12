// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { Svg } from "@amazon-devices/react-native-svg";
import { Stan } from "./Stan";
import { StanCorner, StanHost } from "./StanHost";
import { STAN_POSES, type StanPose } from "./stanArt";
import type { StanCue } from "./stanCues";
import { STAN_COLORS } from "./stanStyle";
import { GuideThemeProvider } from "../layout/GuideThemeContext";

const mount = (node: React.ReactElement): ReactTestRenderer => {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(node);
  });
  return tree;
};
const POSES = Object.keys(STAN_POSES) as StanPose[];
const json = (tree: ReactTestRenderer) => JSON.stringify(tree.toJSON());

describe("Stan", () => {
  it.each(POSES)(
    "renders the %s pose in the art's box, one element per part",
    (pose) => {
      const tree = mount(<Stan pose={pose} width={300} />);
      const svg = tree.root.findByType(Svg);
      expect(svg.props.viewBox).toBe("-290 -320 600 520");
      expect(svg.props.height).toBe(260);
      // The Svg's children are the pose's parts, none dropped.
      const drawn = tree.toJSON() as { children: unknown[] };
      expect(drawn.children).toHaveLength(STAN_POSES[pose].length);
      // The art uses nothing Vega's react-native-svg lacks (no Polygon, no clip, no pattern).
      expect(json(tree)).not.toMatch(/Polygon|Polyline|ClipPath|Pattern/);
    },
  );

  it("paints with Fire's colours, and trades cream and ink on Light", () => {
    const dark = mount(<Stan pose="awake" width={300} />);
    for (const hex of Object.values(STAN_COLORS.dark)) {
      expect(json(dark)).toContain(hex);
    }
    const light = mount(
      <GuideThemeProvider theme="light" setTheme={() => undefined}>
        <Stan pose="awake" width={300} />
      </GuideThemeProvider>,
    );
    expect(STAN_COLORS.light.cream).toBe(STAN_COLORS.dark.ink);
    expect(STAN_COLORS.light.accent).toBe("#E8642C");
    expect(json(light)).toContain(STAN_COLORS.light.cream);
  });
});

describe("the Stan host", () => {
  const texts = (tree: ReactTestRenderer) =>
    tree.root.findAll((n) => (n.type as unknown) === "Text");

  it("shows the line in a bubble above him, in the cue's mood", () => {
    const tree = mount(<StanHost cue={{ mood: "busy", line: "STAND BY…" }} />);
    expect(json(tree)).toContain("STAND BY…");
    expect(tree.root.findAllByType(Svg)).toHaveLength(2); // Stan and the bubble's tail
  });

  it("draws no bubble for a null or blank line", () => {
    for (const line of [null, "", "  "]) {
      const tree = mount(<StanHost cue={{ mood: "shrug", line }} />);
      expect(texts(tree)).toHaveLength(0);
      expect(tree.root.findAllByType(Svg)).toHaveLength(1);
    }
  });

  it("is invisible to accessibility and to the remote", () => {
    const tree = mount(<StanHost cue={{ mood: "idle", line: "HELLO" }} />);
    const host = tree.root.findByProps({
      importantForAccessibility: "no-hide-descendants",
    });
    expect(host.props.pointerEvents).toBe("none");
    expect(host.props.accessible).toBe(false);
    expect(tree.root.findAll((n) => n.props.focusable === true)).toHaveLength(
      0,
    );
  });

  it("is left out in the corner with no cue", () => {
    expect(mount(<StanCorner cue={null} />).toJSON()).toBeNull();
    const cue: StanCue = { mood: "idle", line: "HI" };
    expect(json(mount(<StanCorner cue={cue} />))).toContain("HI");
  });
});
