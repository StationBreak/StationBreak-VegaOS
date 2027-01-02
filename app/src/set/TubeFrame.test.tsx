import React from "react";
import { Image, StyleSheet, Text, View } from "react-native";
import { act, create } from "react-test-renderer";
import { GuideThemeProvider } from "../layout/GuideThemeContext";
import type { GuideTheme } from "../layout/guideTheme";
import { TUBE_IMAGES, TubeFrame } from "./TubeFrame";
import {
  TUBES,
  tubeBounds,
  tubeImageSize,
  type TubeKind,
} from "./tubeGeometry";

declare const __dirname: string;
const fs = jest.requireActual<{
  readFileSync(file: string): {
    readUInt32BE(at: number): number;
    readonly [i: number]: number;
  };
}>("fs");

function draw(kind: TubeKind, theme: GuideTheme = "dark", video = false) {
  let tree!: ReturnType<typeof create>;
  act(() => {
    tree = create(
      <GuideThemeProvider theme={theme} setTheme={() => undefined}>
        <TubeFrame kind={kind} video={video}>
          <Text>picture</Text>
        </TubeFrame>
      </GuideThemeProvider>,
    );
  });
  return tree.root;
}

describe("the tube's geometry (Fire TubeAssetsTest)", () => {
  it("has the manifest's sizes", () => {
    expect(tubeImageSize(TUBES.guide)).toEqual({ width: 798, height: 528 });
    expect(tubeImageSize(TUBES.slate)).toEqual({ width: 1960, height: 1110 });
  });

  it("grows the opening by the reach of its bowed edges", () => {
    expect(tubeBounds(TUBES.guide)).toEqual({
      left: 24,
      top: 20,
      width: 638,
      height: 371,
    });
    const slate = tubeBounds(TUBES.slate);
    expect(slate.left).toBeCloseTo(43.2);
    expect(slate.top).toBeCloseTo(36.2);
    expect(slate.width).toBeCloseTo(1673.6);
    expect(slate.height).toBeCloseTo(828.6);
  });

  it("has every frame image at its manifest size, as an RGBA PNG", () => {
    for (const kind of ["guide", "slate"] as const) {
      for (const tone of ["night", "day"]) {
        for (const layer of ["", "_bezel", "_glass"]) {
          const png = fs.readFileSync(
            `${__dirname}/../../assets/set/tube/tube_${kind}_${tone}${layer}.png`,
          );
          // The IHDR chunk: width, height, then bit depth and colour type (6 is RGBA).
          expect([png.readUInt32BE(16), png.readUInt32BE(20), png[25]]).toEqual(
            [...Object.values(tubeImageSize(TUBES[kind])), 6],
          );
        }
      }
    }
  });
});

describe("TubeFrame", () => {
  // The test window is 750 wide.
  const k = 750 / 1920;

  it("draws the frame of the appearance over the content, shadow spilling outside the box", () => {
    for (const [theme, ground] of [
      ["dark", "#040A08"],
      ["light", "#040A08"],
    ] as const) {
      const root = draw("slate", theme);
      const images = root.findAllByType(Image);
      expect(images.map((i) => i.props.source)).toEqual([
        TUBE_IMAGES.slate[theme].frame,
      ]);
      expect(StyleSheet.flatten(images[0].props.style)).toMatchObject({
        left: -100 * k,
        top: -100 * k,
        width: 1960 * k,
        height: 1110 * k,
      });
      const inner = root.findByType(Text).parent!.parent!;
      expect(StyleSheet.flatten(inner.props.style).backgroundColor).toBe(
        ground,
      );
    }
  });

  it("draws bezel then glass over a video, with no ground behind it", () => {
    const root = draw("guide", "dark", true);
    expect(root.findAllByType(Image).map((i) => i.props.source)).toEqual([
      TUBE_IMAGES.guide.dark.bezel,
      TUBE_IMAGES.guide.dark.glass,
    ]);
    expect(
      root
        .findAllByType(View)
        .map((v) => StyleSheet.flatten(v.props.style)?.backgroundColor)
        .filter(Boolean),
    ).toEqual([]);
  });
});
