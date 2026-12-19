// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// Stan's five still poses, in the Fire app's own art (`art/brand/stan-awake.svg`, `stan-tuning.svg`, `stan-content.svg`, `stan-lost.svg`, `stan-asleep.svg`),
// as data for react-native-svg: its Svg has no SVG-file loader here, and only Path, Rect, Circle, Ellipse and Text are used (no Polygon,
// which Vega's react-native-svg lacks). Coordinates are the art's own, in a 600 x 520 box starting at (-290, -320). Colours are tokens
// (`StanToken`), resolved by `stanStyle.ts`, so Stan follows the viewer's appearance. The art's ground rectangle is not here: the screen is his ground.

export type StanToken = "cream" | "ink" | "accent" | "grey";

export type StanPart =
  | {
      readonly kind: "stroke";
      readonly d: string;
      readonly color: StanToken;
      readonly width: number;
    }
  | { readonly kind: "shape"; readonly d: string; readonly color: StanToken }
  | {
      readonly kind: "disc";
      readonly cx: number;
      readonly cy: number;
      readonly r: number;
      readonly color: StanToken;
    }
  | {
      readonly kind: "oval";
      readonly cx: number;
      readonly cy: number;
      readonly rx: number;
      readonly ry: number;
      readonly color: StanToken;
    }
  | {
      readonly kind: "box";
      readonly x: number;
      readonly y: number;
      readonly w: number;
      readonly h: number;
      readonly rx: number;
      readonly color: StanToken;
    }
  | {
      readonly kind: "glyph";
      readonly text: string;
      readonly x: number;
      readonly y: number;
      readonly size: number;
      readonly color: StanToken;
      readonly anchor: "start" | "middle";
    };

/** The art's view box: x, y, width, height. */
export const STAN_VIEW_BOX = { x: -290, y: -320, width: 600, height: 520 };

const stroke = (d: string, color: StanToken, width: number): StanPart => ({
  kind: "stroke",
  d,
  color,
  width,
});
const shape = (d: string, color: StanToken): StanPart => ({
  kind: "shape",
  d,
  color,
});
const disc = (
  cx: number,
  cy: number,
  r: number,
  color: StanToken,
): StanPart => ({ kind: "disc", cx, cy, r, color });
const oval = (
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  color: StanToken,
): StanPart => ({ kind: "oval", cx, cy, rx, ry, color });
const box = (
  x: number,
  y: number,
  w: number,
  h: number,
  rx: number,
  color: StanToken,
): StanPart => ({ kind: "box", x, y, w, h, rx, color });
const glyph = (
  text: string,
  x: number,
  y: number,
  size: number,
  color: StanToken,
  anchor: "start" | "middle",
): StanPart => ({ kind: "glyph", text, x, y, size, color, anchor });

const awake: readonly StanPart[] = [
  stroke("M-55 86 L-55 150", "cream", 10),
  stroke("M55 86 L55 150", "cream", 10),
  box(-91, 146, 46, 20, 10, "accent"),
  box(45, 146, 46, 20, 10, "accent"),
  stroke("M-6 -96 L-62 -178", "cream", 9),
  stroke("M6 -96 L58 -186", "cream", 9),
  disc(-62, -178, 9, "accent"),
  disc(58, -186, 9, "accent"),
  shape("M-22 -88 A22 22 0 0 1 22 -88 Z", "cream"),
  stroke("M-116 20 Q-150 55 -140 92", "cream", 10),
  disc(-140, 94, 12, "cream"),
  stroke("M116 20 Q150 55 140 92", "cream", 10),
  disc(140, 94, 12, "cream"),
  box(-120, -90, 240, 180, 36, "cream"),
  box(-100, -70, 144, 136, 30, "ink"),
  disc(82, -42, 13, "accent"),
  disc(82, -4, 13, "ink"),
  stroke("M68 34 L96 34", "ink", 5),
  stroke("M68 46 L96 46", "ink", 5),
  stroke("M68 58 L96 58", "ink", 5),
  oval(-58, -14, 12, 16, "cream"),
  disc(-58, -13, 6, "ink"),
  oval(2, -14, 12, 16, "cream"),
  disc(2, -13, 6, "ink"),
  stroke("M-48 22 Q-28 40 -8 22", "cream", 7),
  disc(-86, 12, 9, "accent"),
  disc(30, 12, 9, "accent"),
];

const tuning: readonly StanPart[] = [
  stroke("M-55 86 L-55 150", "cream", 10),
  stroke("M55 86 L55 150", "cream", 10),
  box(-91, 146, 46, 20, 10, "accent"),
  box(45, 146, 46, 20, 10, "accent"),
  stroke("M-6 -96 L-62 -178", "cream", 9),
  stroke("M6 -96 L58 -186", "cream", 9),
  disc(-62, -178, 9, "accent"),
  disc(58, -186, 9, "accent"),
  shape("M-22 -88 A22 22 0 0 1 22 -88 Z", "cream"),
  stroke("M-116 10 Q-166 22 -130 52", "cream", 10),
  disc(-128, 54, 12, "cream"),
  stroke("M116 -10 Q190 -60 152 -140 Q132 -176 80 -186", "cream", 10),
  disc(78, -186, 12, "cream"),
  box(-120, -90, 240, 180, 36, "cream"),
  box(-100, -70, 144, 136, 30, "ink"),
  disc(82, -42, 13, "accent"),
  disc(82, -4, 13, "ink"),
  stroke("M68 34 L96 34", "ink", 5),
  stroke("M68 46 L96 46", "ink", 5),
  stroke("M68 58 L96 58", "ink", 5),
  oval(-58, -14, 12, 16, "cream"),
  disc(-54, -22, 6, "ink"),
  oval(2, -14, 12, 16, "cream"),
  disc(6, -22, 6, "ink"),
  stroke("M-46 24 Q-28 36 -10 24", "cream", 7),
  disc(-11, 31, 7, "accent"),
  stroke("M34 -212 Q46 -224 60 -220", "accent", 6),
  stroke("M28 -196 Q24 -210 32 -220", "accent", 6),
];

const content: readonly StanPart[] = [
  stroke("M-55 86 L-55 150", "cream", 10),
  stroke("M55 86 L55 150", "cream", 10),
  box(-91, 146, 46, 20, 10, "accent"),
  box(45, 146, 46, 20, 10, "accent"),
  stroke("M-6 -96 L-62 -178", "cream", 9),
  stroke("M6 -96 L58 -186", "cream", 9),
  disc(-62, -178, 9, "accent"),
  disc(58, -186, 9, "accent"),
  shape("M-22 -88 A22 22 0 0 1 22 -88 Z", "cream"),
  stroke("M-116 10 Q-160 30 -150 70", "cream", 10),
  disc(-150, 72, 12, "cream"),
  stroke("M116 0 Q165 -20 170 -70", "cream", 10),
  disc(170, -74, 12, "cream"),
  box(-120, -90, 240, 180, 36, "cream"),
  box(-100, -70, 144, 136, 30, "ink"),
  disc(82, -42, 13, "accent"),
  disc(82, -4, 13, "ink"),
  stroke("M68 34 L96 34", "ink", 5),
  stroke("M68 46 L96 46", "ink", 5),
  stroke("M68 58 L96 58", "ink", 5),
  stroke("M-72 -8 Q-58 -28 -44 -8", "cream", 7),
  stroke("M-12 -8 Q2 -28 16 -8", "cream", 7),
  stroke("M-52 18 Q-28 44 -4 18", "cream", 7),
  disc(-86, 12, 9, "accent"),
  disc(30, 12, 9, "accent"),
  stroke("M190 -104 Q200 -92 196 -78", "accent", 6),
  stroke("M148 -108 Q140 -96 146 -82", "accent", 6),
];

const lost: readonly StanPart[] = [
  stroke("M-55 86 L-55 150", "cream", 10),
  stroke("M55 86 L55 150", "cream", 10),
  box(-91, 146, 46, 20, 10, "accent"),
  box(45, 146, 46, 20, 10, "accent"),
  stroke("M-6 -96 Q-58 -152 -104 -120", "cream", 9),
  stroke("M6 -96 Q58 -152 104 -118", "cream", 9),
  disc(-104, -120, 9, "accent"),
  disc(104, -118, 9, "accent"),
  shape("M-22 -88 A22 22 0 0 1 22 -88 Z", "cream"),
  stroke("M-116 0 Q-160 -4 -176 -46", "cream", 10),
  disc(-177, -50, 12, "cream"),
  stroke("M116 0 Q160 -4 176 -46", "cream", 10),
  disc(177, -50, 12, "cream"),
  box(-120, -90, 240, 180, 36, "cream"),
  box(-100, -70, 144, 136, 30, "ink"),
  disc(82, -42, 13, "accent"),
  disc(82, -4, 13, "ink"),
  stroke("M68 34 L96 34", "ink", 5),
  stroke("M68 46 L96 46", "ink", 5),
  stroke("M68 58 L96 58", "ink", 5),
  oval(-58, -14, 12, 16, "cream"),
  disc(-64, -14, 6, "ink"),
  oval(2, -14, 12, 16, "cream"),
  disc(-4, -14, 6, "ink"),
  stroke("M-72 -42 L-46 -46", "cream", 6),
  stroke("M-10 -52 L16 -42", "cream", 6),
  stroke("M-46 32 L-12 26", "cream", 7),
  glyph("?", 0, -150, 96, "accent", "middle"),
];

// Asleep (Fire `stan-asleep.svg`) without its Zs, which drift up on their own (SleepZs). Two approximations of the art, as Vega's react-native-svg
// has no clip and the parts have no rotation: the nightcap has no stripes, and each slipper is the art's turned 34 x 46 box drawn as a round stroke.
const CAP =
  "M-42 -100 C-44 -142 -100 -178 -150 -152 C-172 -140 -184 -108 -184 -76 C-172 -104 -160 -122 -142 -120 C-130 -118 -128 -88 -130 -56 Z";
const asleep: readonly StanPart[] = [
  stroke("M-30 86 L-33 116", "cream", 10),
  stroke("M30 86 L33 116", "cream", 10),
  stroke("M-35.8 121.1 L-34.2 132.9", "accent", 34),
  stroke("M35.8 121.1 L34.2 132.9", "accent", 34),
  stroke("M-6 -96 L-62 -178", "cream", 9),
  stroke("M6 -96 L58 -186", "cream", 9),
  disc(-62, -178, 9, "accent"),
  disc(58, -186, 9, "accent"),
  shape("M-22 -88 A22 22 0 0 1 22 -88 Z", "cream"),
  shape(CAP, "accent"),
  disc(-184, -62, 16, "cream"),
  stroke("M-116 10 Q-150 40 -128 76", "cream", 10),
  disc(-126, 78, 12, "cream"),
  box(-120, -90, 240, 180, 36, "cream"),
  box(-100, -70, 144, 136, 30, "ink"),
  disc(82, -42, 13, "accent"),
  disc(82, -4, 13, "ink"),
  stroke("M68 34 L96 34", "ink", 5),
  stroke("M68 46 L96 46", "ink", 5),
  stroke("M68 58 L96 58", "ink", 5),
  stroke("M-72 -16 Q-58 2 -44 -16", "cream", 7),
  stroke("M-12 -16 Q2 2 16 -16", "cream", 7),
  stroke("M-35 28 A7 7 0 1 1 -21 28 A7 7 0 1 1 -35 28", "cream", 6),
  disc(-86, 12, 9, "accent"),
  disc(30, 12, 9, "accent"),
  // The teddy.
  disc(127, 36, 9, "grey"),
  disc(157, 36, 9, "grey"),
  disc(142, 52, 21, "grey"),
  disc(122, 92, 9, "grey"),
  disc(162, 92, 9, "grey"),
  disc(127, 120, 10, "grey"),
  disc(157, 120, 10, "grey"),
  oval(142, 98, 22, 26, "grey"),
  oval(142, 59, 9, 7, "cream"),
  disc(142, 56, 3, "ink"),
  disc(134, 47, 2.6, "ink"),
  disc(150, 47, 2.6, "ink"),
  shape("M142 75 l-12 -7 v14 Z M142 75 l12 -7 v14 Z", "accent"),
  stroke("M116 2 Q186 14 184 70 Q182 102 160 104", "cream", 10),
  disc(158, 104, 12, "cream"),
];

/** The pose each look draws (Fire's moods: Idle is awake, Busy is tuning the aerial, Pleased and Cheer are content, Shrug is lost; off the air he is asleep). */
export type StanPose = "awake" | "tuning" | "content" | "lost" | "asleep";

export const STAN_POSES: Readonly<Record<StanPose, readonly StanPart[]>> = {
  awake,
  tuning,
  content,
  lost,
  asleep,
};
