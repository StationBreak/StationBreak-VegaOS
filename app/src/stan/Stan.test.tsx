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
  "opening",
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
      const groups = groupsOf(layers, moves, actOf(pose).snow !== undefined);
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

  it("stretches the waving arm along its own line, then turns it", () => {
    // RN applies the list last first: un-turn to the x axis, stretch, turn back, then wave.
    expect(json(mount(stan("opening")))).toMatch(
      /\{"rotate":[^}]*\},\{"rotate":"(-[\d.]+)deg"\},\{"scaleX":[^}]*\},\{"rotate":"[\d.]+deg"\}/,
    );
  });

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
    // Everyone's bezel is clipped too, under its own ids.
    expect(json(mount(stan("idle")))).not.toMatch(/stanCap|rotation/);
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

  it("with a ground of his own he is drawn on it whatever the viewer's appearance", () => {
    const light = (node: React.ReactElement) =>
      mount(
        <GuideThemeProvider theme="light" setTheme={() => undefined}>
          {node}
        </GuideThemeProvider>,
      );
    const dark = json(mount(stan("idle")));
    expect(json(light(stan("idle", { ground: "dark" })))).toBe(dark);
    expect(json(light(stan("idle")))).not.toBe(dark);
  });

  it("the opening's face is three eyes and three mouths in layers of their own, his legs and feet two more", () => {
    const ids = layersOf(actOf("opening").look).map((l) => l.id);
    expect(ids).toEqual(
      expect.arrayContaining([
        "eyes",
        "pupils",
        "eyes.sleep",
        "eyes.happy",
        "mouth.o",
        "mouth.small",
        "mouth.smile",
        "legs",
        "feet",
        "armL",
        "armR",
        "cheeks",
      ]),
    );
    expect(new Set(ids).size).toBe(ids.length);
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

describe("the static on his screen", () => {
  const tiles = (pose: StanPose) =>
    mount(stan(pose)).root.findAll(
      (n) => n.props.source?.uri?.startsWith("data:image/png") === true,
    );

  it("is on his screen in the three scenes that have it, six tiles each, and nowhere else", () => {
    for (const pose of POSES) {
      const has = ["standby", "noSignal", "trouble"].includes(pose);
      expect(actOf(pose).snow !== undefined).toBe(has);
      // `Animated.Image` shows as a host element and its component: count by uri.
      expect(new Set(tiles(pose).map((n) => n.props.source.uri)).size).toBe(
        has ? 6 : 0,
      );
    }
  });

  it("fades his face by it, and draws it over his face and under his bandage", () => {
    const groups = groupsOf(
      layersOf(actOf("trouble").look),
      actOf("trouble").moves,
      true,
    );
    const ids = groups.map((g) => g.id);
    expect(groups.filter((g) => g.face).map((g) => g.id)).toEqual([
      "eyes",
      "mouth.wavy",
    ]);
    // His body does not join his face when they are both still.
    expect(ids.indexOf("body")).toBeLessThan(ids.indexOf("eyes"));
    expect(groups.find((g) => g.id === "body")?.face).toBe(false);
    // The bandage is after the face, so it stays in front of the static.
    expect(ids.indexOf("bandage")).toBeGreaterThan(ids.indexOf("mouth.wavy"));
  });

  it("with reduce motion every scene holds Fire's t = 3 s frame, which is clean", () => {
    for (const pose of ["standby", "noSignal", "trouble"] as const) {
      const { snow } = actOf(pose);
      const c = snow!.terms[0];
      const v = stillValue(c.periodMs);
      const { inputRange: x, outputRange: y } = c.keys;
      const i = x.findIndex((k) => k >= v);
      const at =
        y[i - 1] + ((y[i] - y[i - 1]) * (v - x[i - 1])) / (x[i] - x[i - 1]);
      expect(at).toBe(0);
    }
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

  it("parts that keep the same time share a loop: standby's ears, arm, eyes and snow run on five, not twelve", () => {
    mount(stan("standby"));
    // The ears' two jiggles, the 5.2 s picture, the tile in turn and the bar rolling.
    expect(start).toHaveBeenCalledTimes(5);
  });

  it("with reduce motion nothing runs and every loop holds Fire's t = 3 s frame", () => {
    const set = jest.spyOn(Animated.Value.prototype, "setValue");
    mount(stan("standby", { still: true }));
    expect(start).not.toHaveBeenCalled();
    expect(set.mock.calls.map(([v]) => v).sort()).toEqual(
      periodsOf(actOf("standby"))
        .map((ms) => stillValue(ms))
        .sort(),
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

describe("Stan's bezel (Fire StanPainter)", () => {
  // The bezel's outer edge ends 51 right of the middle thin, 55 bold; his figure is 360 of the art's 600 units wide.
  const edges = (width: number, dp: number) => {
    const drawn = json(mount(stan("idle", { width, dp })));
    return [drawn.includes("0 0 1 51-40"), drawn.includes("0 0 1 55-40")];
  };

  it("is thin from 180 dp tall and bold under it, by the caller's dp", () => {
    expect(edges(300, 1)).toEqual([true, false]);
    expect(edges(299, 1)).toEqual([false, true]);
    expect(edges(600, 2)).toEqual([true, false]);
    expect(edges(598, 2)).toEqual([false, true]);
  });

  it.each(POSES)(
    "%s wears one, between his cream cabinet and his screen",
    (pose) => {
      const body = layersOf(actOf(pose).look).find((l) => l.id === "body")!;
      const at = body.parts.findIndex((p) => p.kind === "bezel");
      expect(body.parts[at - 1]).toMatchObject({ w: 240, color: "cream" });
      expect(body.parts[at + 1]).toMatchObject({ w: 144, color: "ink" });
    },
  );
});
