import React from "react";
import { Image } from "react-native";
import { act, create } from "react-test-renderer";
import { RadialGradient, Stop, Svg } from "@amazon-devices/react-native-svg";
import { StanGround } from "./Ground";
import { STAN_GROUND } from "./stanStyle";

const mount = (node: React.ReactElement) => {
  let tree!: ReturnType<typeof create>;
  act(() => {
    tree = create(node);
  });
  return tree;
};

describe("the ground", () => {
  it("lifts toward the left or the middle, 0.8 across, from Fire's lift colour to its edge", () => {
    for (const [kind, cx, cy] of [
      ["left", 0.32, 0.5],
      ["centre", 0.5, 0.42],
    ] as const) {
      const tree = mount(<StanGround kind={kind} k={0.5} />);
      expect(tree.root.findByType(RadialGradient).props).toMatchObject({
        cx,
        cy,
        r: 0.8,
      });
      const stops = tree.root.findAllByType(Stop).map((s) => s.props);
      expect(stops.map((s) => s.stopColor)).toEqual([
        STAN_GROUND.lift,
        STAN_GROUND.edge,
      ]);
      // The stage, 1920 x 1080, at k.
      expect(tree.root.findByType(Svg).props).toMatchObject({
        width: 960,
        height: 540,
      });
    }
  });

  it("repeats the dots over a rectangle turned 30 degrees about the stage's left edge", () => {
    const tree = mount(<StanGround kind="left" k={0.5} />);
    const dots = tree.root.findByType(Image);
    expect(dots.props.resizeMode).toBe("repeat");
    expect(dots.props.source.uri).toMatch(/^data:image\/png;base64,/);
    const box = dots.parent!.props.style;
    expect(box).toMatchObject({ left: 0, top: -480, width: 1102, height: 948 });
    expect(box.transform).toEqual([{ rotate: "30deg" }]);
    expect(box.transformOrigin).toEqual([0, 480, 0]);
  });

  it("is hidden from accessibility and the remote", () => {
    const tree = mount(<StanGround kind="left" k={1} />);
    expect(JSON.stringify(tree.toJSON())).toContain('"pointerEvents":"none"');
  });
});
