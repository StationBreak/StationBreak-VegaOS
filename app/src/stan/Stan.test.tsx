import React from "react";
import { Animated } from "react-native";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { Circle, Svg } from "@amazon-devices/react-native-svg";
import { Stan, groupsOf } from "./Stan";
import { actOf, periodsOf, type StanPose } from "./stanActs";
import { layersOf } from "./stanArt";
import { stillValue } from "./stanMotion";
import { STAN_COLORS } from "./stanStyle";
import { GuideThemeProvider } from "../layout/GuideThemeContext";

const POSES: readonly StanPose[] = [
  "idle",
  "busy",
  "pleased",
  "shrug",
  "cheer",
  "dozing",
  "standby",
  "offAir",
  "noSignal",
  "trouble",
];

const stop = jest.fn();
const start = jest.fn();
beforeEach(() => {
  stop.mockClear();
  start.mockClear();
  jest.spyOn(Animated, "loop").mockImplementation(
    () =>
      ({
        start,
        stop,
        reset: jest.fn(),
      }) as unknown as Animated.CompositeAnimation,
  );
});
afterEach(() => jest.restoreAllMocks());

const mount = (node: React.ReactElement): ReactTestRenderer => {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(node);
  });
  return tree;
};
const json = (tree: ReactTestRenderer) => JSON.stringify(tree.toJSON());
const stan = (pose: StanPose, extra: object = {}) => (
  <Stan pose={pose} width={300} {...extra} />
);

describe("Stan, made of parts", () => {
  it.each(POSES)(
    "%s: one Svg in the art's box for each part that moves and each run of still ones between, none dropped",
    (pose) => {
      const tree = mount(stan(pose));
      const { look, moves } = actOf(pose);
      const layers = layersOf(look);
      const groups = groupsOf(layers, moves);
      const svgs = tree.root.findAllByType(Svg);
      expect(svgs).toHaveLength(groups.length);
      for (const svg of svgs) {
        expect(svg.props.viewBox).toBe("-290 -320 600 520");
        expect(svg.props.height).toBe(260);
      }
      // Every part of every layer is drawn, and each layer that moves is on its own.
      const drawn = (n: ReactTestRenderer["root"]): number =>
        n.children.reduce<number>(
          (sum, c) => sum + (typeof c === "string" ? 0 : 1 + drawn(c)),
          0,
        );
      expect(drawn(tree.root)).toBeGreaterThan(layers.length);
      for (const id of Object.keys(moves)) {
        expect(groups.find((g) => g.id === id)?.move).toBeDefined();
      }
      expect(groups.filter((g) => g.move).length).toBe(
        Object.keys(moves).length,
      );
    },
  );

  it("keeps the parts that do not move together, so a still Stan is one Svg", () => {
    expect(groupsOf(layersOf(actOf("trouble").look), {})).toHaveLength(1);
    // Idle: two ears, the body with its arms, the eyes, the pupils, and the mouth.
    expect(
      groupsOf(layersOf(actOf("idle").look), actOf("idle").moves),
    ).toHaveLength(6);
  });

  it("each pose has the parts Fire gives him", () => {
    const ids = (pose: StanPose) => layersOf(actOf(pose).look).map((l) => l.id);
    expect(ids("standby")).toEqual([
      "earL",
      "earR",
      "armL",
      "armR",
      "body",
      "eyes",
      "pupils",
      "mouth.tongue",
      "mouth.smile",
      "cheeks",
    ]);
    expect(ids("noSignal")).toEqual([
      "earL",
      "earR",
      "armL",
      "armR",
      "body",
      "eyes",
      "pupils",
      "brows",
      "mouth.flat",
      "question",
    ]);
    expect(ids("offAir")).toEqual([
      "earL",
      "earR",
      "cap",
      "armL",
      "body",
      "eyes",
      "mouth.o",
      "cheeks",
      "bear",
    ]);
    expect(ids("trouble")).toEqual([
      "legR",
      "earL",
      "earR",
      "armL",
      "armR",
      "body",
      "eyes",
      "mouth.wavy",
      "bandage",
      "smoke0",
      "smoke1",
      "smoke2",
    ]);
    expect(ids("dozing")).not.toContain("bear");
    expect(ids("cheer")).toContain("cheeks");
    expect(ids("shrug")).not.toContain("question");
  });

  it("the sleeper's cap is striped inside a clip and his slippers are turned; nobody else has either", () => {
    const asleep = json(mount(stan("offAir")));
    expect(asleep).toContain('"id":"stanCap"');
    expect(asleep).toContain('"clipPath":"url(#stanCap)"');
    expect(asleep).toContain('"rotation":-8');
    expect(asleep).toContain('"rotation":8');
    expect(json(mount(stan("idle")))).not.toMatch(/ClipPath|rotation/);
  });

  it("uses nothing Vega's react-native-svg lacks", () => {
    for (const pose of POSES) {
      expect(json(mount(stan(pose)))).not.toMatch(
        /Polygon|Polyline|TextPath|Symbol|Pattern|Marker|ForeignObject/,
      );
    }
  });

  it("paints with Fire's colours, and trades cream and ink on Light", () => {
    const dark = mount(stan("offAir"));
    for (const hex of Object.values(STAN_COLORS.dark)) {
      expect(json(dark)).toContain(hex);
    }
    const light = mount(
      <GuideThemeProvider theme="light" setTheme={() => undefined}>
        {stan("idle")}
      </GuideThemeProvider>,
    );
    expect(STAN_COLORS.light.cream).toBe(STAN_COLORS.dark.ink);
    expect(json(light)).toContain(STAN_COLORS.light.cream);
  });

  it("the O of his mouth is a ring, not a disc", () => {
    const rings = (pose: StanPose) =>
      mount(stan(pose))
        .root.findAllByType(Circle)
        .filter((c) => c.props.fill === "none");
    expect(rings("dozing")).toHaveLength(1);
    expect(rings("dozing")[0].props).toMatchObject({ r: 6.5, strokeWidth: 6 });
    expect(rings("idle")).toHaveLength(0);
  });
});

describe("Stan's loops", () => {
  it.each(POSES)(
    "%s starts one native loop for each period his parts keep and stops every one when he goes",
    (pose) => {
      const want = periodsOf(actOf(pose)).length;
      const timing = jest.spyOn(Animated, "timing");
      const tree = mount(stan(pose));
      expect(start).toHaveBeenCalledTimes(want);
      expect(stop).not.toHaveBeenCalled();
      for (const [, config] of timing.mock.calls) {
        expect(config.useNativeDriver).toBe(true);
      }
      expect(timing.mock.calls.map(([, c]) => c.duration).sort()).toEqual(
        periodsOf(actOf(pose)).sort(),
      );
      act(() => tree.unmount());
      expect(stop).toHaveBeenCalledTimes(want);
    },
  );

  it("parts that keep the same time share a loop: standby's ears, arm and eyes run on three, not seven", () => {
    mount(stan("standby"));
    expect(start).toHaveBeenCalledTimes(3);
  });

  it("with reduce motion nothing runs and every loop holds Fire's t = 3 s frame", () => {
    const set = jest.spyOn(Animated.Value.prototype, "setValue");
    mount(stan("standby", { still: true }));
    expect(start).not.toHaveBeenCalled();
    expect(set.mock.calls.map(([v]) => v).sort()).toEqual(
      periodsOf(actOf("standby")).map(stillValue).sort(),
    );
  });

  it("a line to say adds the talking loop and keeps the others running", () => {
    const tree = mount(stan("idle"));
    expect(start).toHaveBeenCalledTimes(2);
    act(() => tree.update(stan("idle", { talking: true })));
    expect(start).toHaveBeenCalledTimes(3);
    expect(stop).not.toHaveBeenCalled();
    act(() => tree.update(stan("idle", { talking: false })));
    expect(stop).toHaveBeenCalledTimes(1);
  });
});
