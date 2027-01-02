// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React, { useMemo, useRef } from "react";
import {
  Animated,
  StyleSheet,
  useWindowDimensions,
  View,
  type ViewStyle,
} from "react-native";
import {
  Circle,
  ClipPath,
  Defs,
  Ellipse,
  G,
  Path,
  Rect,
  Svg,
  Text,
} from "@amazon-devices/react-native-svg";
import { dpUnit } from "../layout/designScale";
import { useGuideTheme } from "../layout/GuideThemeContext";
import type { GuideTheme } from "../layout/guideTheme";
import { tileUris } from "../live/staticNoiseTiles";
import { StanBezel, stanBezelFor, type StanBezelSize } from "../set/StanBezel";
import {
  actOf,
  periodsOf,
  reach,
  SNOW_ROLL,
  SNOW_TILES,
  type Drive,
  type Move,
  type StanPose,
} from "./stanActs";
import {
  layersOf,
  ORIGINS,
  STAN_FIGURE_HEIGHT,
  STAN_VIEW_BOX,
  type Layer,
  type StanPart,
  type StanToken,
} from "./stanArt";
import { STAN_COLORS, STAN_VOICE } from "./stanStyle";
import { Clock } from "./useLoop";

// Stan, in one of the Fire app's moods or scenes (stanActs.ts), made of parts: each part that moves is its own layer, an Animated.View over its own
// Svg, turned, shifted, stretched or faded on the native driver by a loop it shares with the other parts that keep its time. The rest of him is
// one Svg. Nothing is redrawn per frame and no JavaScript runs while he moves. Decoration only: no semantics, nothing focusable.

export interface StanProps {
  readonly pose: StanPose;
  /** Drawn this wide; the height keeps the art's proportions. */
  readonly width: number;
  /** How much of `width` is one of Fire's dp, which picks the bezel's size; the window's, unless the caller draws him in dp. */
  readonly dp?: number;
  /** Reduce motion: nothing runs, and each part holds Fire's t = 3 s frame. */
  readonly still?: boolean;
  /** A new line is up: his mouth flips between a smile and an O (not while he is busy or asleep). */
  readonly talking?: boolean;
  /**
   * The ground he stands on, when it is not the viewer's: Fire draws the live screen's Stan, the cards' and the opening's, on the Dark ground
   * whatever the appearance (`StanPalette.Dark`), so those say "dark".
   */
  readonly ground?: GuideTheme;
  /** A loop the caller runs: his parts of that period read it, and he starts none for it. */
  readonly shared?: {
    readonly periodMs: number;
    readonly value: Animated.Value;
  };
}

const stroked = { strokeLinecap: "round", strokeLinejoin: "round" } as const;

type Paint = Readonly<Record<StanToken, string>>;

function part(
  p: StanPart,
  key: number,
  paint: Paint,
  bezel: StanBezelSize,
): React.ReactElement {
  switch (p.kind) {
    case "stroke":
      return (
        <Path
          key={key}
          d={p.d}
          fill="none"
          stroke={paint[p.color]}
          strokeWidth={p.width}
          {...stroked}
        />
      );
    case "shape":
      return <Path key={key} d={p.d} fill={paint[p.color]} />;
    case "disc":
      return (
        <Circle
          key={key}
          cx={p.cx}
          cy={p.cy}
          r={p.r}
          fill={p.ring === undefined ? paint[p.color] : "none"}
          stroke={p.ring === undefined ? undefined : paint[p.color]}
          strokeWidth={p.ring}
        />
      );
    case "oval":
      return (
        <Ellipse
          key={key}
          cx={p.cx}
          cy={p.cy}
          rx={p.rx}
          ry={p.ry}
          fill={paint[p.color]}
        />
      );
    case "box":
      return (
        <Rect
          key={key}
          x={p.x}
          y={p.y}
          width={p.w}
          height={p.h}
          rx={p.rx}
          fill={paint[p.color]}
          stroke={p.edge ? paint[p.edge.color] : undefined}
          strokeWidth={p.edge?.width}
        />
      );
    case "glyph":
      return (
        <Text
          key={key}
          x={p.x}
          y={p.y}
          fontSize={p.size}
          fontFamily={STAN_VOICE.fontFamily}
          textAnchor={p.anchor}
          fill={paint[p.color]}
        >
          {p.text}
        </Text>
      );
    case "turn":
      return (
        <G key={key} rotation={p.deg} originX={p.px} originY={p.py}>
          {p.parts.map((q, i) => part(q, i, paint, bezel))}
        </G>
      );
    case "clip":
      return (
        <React.Fragment key={key}>
          <Defs>
            <ClipPath id={p.id}>
              <Path d={p.d} />
            </ClipPath>
          </Defs>
          <G clipPath={`url(#${p.id})`}>
            {p.parts.map((q, i) => part(q, i, paint, bezel))}
          </G>
        </React.Fragment>
      );
    case "bezel":
      return <StanBezel key={key} size={bezel} />;
  }
}

type Clocks = (periodMs: number) => Animated.Value;
type AnimatedStyle = Animated.WithAnimatedValue<ViewStyle>;

/** An Animated style value for a drive: one interpolation of the loops it reads. `out` turns its number into the style's unit. */
function nodeOf(
  d: Drive,
  clock: Clocks,
  out: (n: number) => number | string,
): Animated.AnimatedInterpolation<number> {
  const [only] = d.terms;
  if (d.terms.length === 1 && d.gate === undefined) {
    return clock(only.periodMs).interpolate({
      inputRange: only.keys.inputRange,
      outputRange: only.keys.outputRange.map(out) as number[],
    });
  }
  // A sum of loops, times a gate: the native driver adds and multiplies, and one linear map turns the result into the unit.
  let sum:
    Animated.AnimatedAddition<number> | Animated.AnimatedInterpolation<number> =
    clock(only.periodMs).interpolate(only.keys);
  for (const t of d.terms.slice(1)) {
    sum = Animated.add(sum, clock(t.periodMs).interpolate(t.keys));
  }
  const live = d.gate
    ? Animated.multiply(clock(d.gate.periodMs).interpolate(d.gate.keys), sum)
    : sum;
  const r = reach(d);
  return live.interpolate({
    inputRange: [-r, r],
    outputRange: [out(-r), out(r)] as number[],
  });
}

/** The style that makes a layer do `move`: `u` pixels to a Stan unit, turning and scaling about `origin` (art units). */
function styleOf(
  move: Move,
  origin: readonly [number, number],
  u: number,
  clock: Clocks,
): AnimatedStyle {
  const transform: Record<
    string,
    Animated.AnimatedInterpolation<number> | string
  >[] = [];
  const add = (
    key: string,
    d: Drive | undefined,
    out: (n: number) => number | string,
  ) => {
    if (d) transform.push({ [key]: nodeOf(d, clock, out) });
  };
  add("translateX", move.x, (n) => n * u);
  add("translateY", move.y, (n) => n * u);
  add("rotate", move.rot, (n) => `${n}deg`);
  if (move.reachOut) {
    const { deg, by } = move.reachOut;
    transform.push({ rotate: `${deg}deg` });
    add("scaleX", by, (n) => n);
    transform.push({ rotate: `${-deg}deg` });
  }
  add("scaleY", move.sy, (n) => n);
  add("scale", move.scale, (n) => n);
  return {
    opacity: move.alpha ? nodeOf(move.alpha, clock, (n) => n) : undefined,
    transform: transform as unknown as AnimatedStyle["transform"],
    transformOrigin: [
      (origin[0] - STAN_VIEW_BOX.x) * u,
      (origin[1] - STAN_VIEW_BOX.y) * u,
      0,
    ],
  };
}

/** Layers drawn as one Svg: a part that moves alone, or the run of still ones between. */
export interface Group {
  readonly id: string;
  readonly parts: readonly StanPart[];
  readonly move?: Move;
  /** Part of his face, which the static on his screen fades out. */
  readonly face: boolean;
}

const isFace = (id: string) =>
  ["eyes", "pupils", "brows", "cheeks"].includes(id) ||
  id.startsWith("eyes.") ||
  id.startsWith("mouth.");

/** `layers` with every run of layers that do not move joined into one, so only what moves costs a view of its own. */
export function groupsOf(
  layers: readonly Layer[],
  moves: Readonly<Record<string, Move>>,
  /** Keep his face apart from the rest, so the static can fade it. */
  apart = false,
): Group[] {
  const out: Group[] = [];
  for (const l of layers) {
    const move = moves[l.id];
    const face = isFace(l.id);
    const last = out[out.length - 1];
    if (
      move === undefined &&
      last &&
      last.move === undefined &&
      (!apart || last.face === face)
    ) {
      out[out.length - 1] = { ...last, parts: [...last.parts, ...l.parts] };
    } else {
      out.push({ id: l.id, parts: l.parts, move, face });
    }
  }
  return out;
}

/**
 * The static on his screen (Fire `drawSnow`): the noise tile in turn, stretched over the screen (144 x 136 at -100, -70, rounded 30), and a cream bar
 * rolling down it at 22% opacity, all faded by `alpha`. Every tile is mounted and one is shown at a time, so a swap is an opacity and waits on no image.
 */
function Snow({
  alpha,
  u,
  clock,
  cream,
}: {
  readonly alpha: Drive;
  readonly u: number;
  readonly clock: Clocks;
  readonly cream: string;
}) {
  const [w, h] = [144 * u, 136 * u];
  const roll = clock(SNOW_ROLL.periodMs).interpolate({
    inputRange: [0, 1],
    outputRange: [0, h],
  });
  return (
    <Animated.View
      style={{
        position: "absolute",
        left: (-100 - STAN_VIEW_BOX.x) * u,
        top: (-70 - STAN_VIEW_BOX.y) * u,
        width: w,
        height: h,
        borderRadius: 30 * u,
        overflow: "hidden",
        opacity: nodeOf(alpha, clock, (n) => n),
      }}
    >
      {tileUris().map((uri, i) => (
        <Animated.Image
          key={uri}
          source={{ uri }}
          resizeMode="stretch"
          style={[
            StyleSheet.absoluteFill,
            {
              opacity: nodeOf({ terms: [SNOW_TILES[i]] }, clock, (n) => n),
            },
          ]}
        />
      ))}
      <Animated.View
        style={{
          position: "absolute",
          width: w,
          height: 22 * u,
          backgroundColor: cream,
          opacity: 0.22,
          transform: [{ translateY: roll }],
        }}
      />
    </Animated.View>
  );
}

export const Stan = ({
  pose,
  width,
  dp,
  still = false,
  talking = false,
  ground,
  shared,
}: StanProps) => {
  const { theme } = useGuideTheme();
  const paint = STAN_COLORS[ground ?? theme];
  const { x, y, width: vw, height: vh } = STAN_VIEW_BOX;
  const height = (width * vh) / vw;
  const u = width / vw;
  const window = useWindowDimensions();
  const bezel = stanBezelFor(
    (STAN_FIGURE_HEIGHT * u) / (dp ?? dpUnit(window.width)),
  );
  const act = useMemo(() => actOf(pose, talking), [pose, talking]);
  const groups = useMemo(
    () => groupsOf(layersOf(act.look), act.moves, act.snow !== undefined),
    [act],
  );
  const periods = useMemo(() => periodsOf(act), [act]);
  // One value to a period, kept for as long as he is up, so gaining a loop (a line to say) does not restart the ones running.
  const bank = useRef(new Map<number, Animated.Value>()).current;
  const clock: Clocks = (periodMs) => {
    if (shared?.periodMs === periodMs) return shared.value;
    let v = bank.get(periodMs);
    if (v === undefined) {
      v = new Animated.Value(0);
      bank.set(periodMs, v);
    }
    return v;
  };
  // His body, in front of or behind the face: with static on his screen the face is faded by it, and the static is drawn over the face.
  const first = groups.findIndex((g) => g.face);
  const last =
    groups.length - 1 - [...groups].reverse().findIndex((g) => g.face);
  const draw = (all: readonly Group[]) =>
    all.map((g) => {
      const svg = (
        <Svg width={width} height={height} viewBox={`${x} ${y} ${vw} ${vh}`}>
          {g.parts.map((p, i) => part(p, i, paint, bezel))}
        </Svg>
      );
      return g.move === undefined ? (
        <View key={g.id} style={StyleSheet.absoluteFill}>
          {svg}
        </View>
      ) : (
        <Animated.View
          key={g.id}
          style={[
            StyleSheet.absoluteFill,
            styleOf(g.move, ORIGINS[g.id] ?? [0, 0], u, clock),
          ]}
        >
          {svg}
        </Animated.View>
      );
    });
  const body = (
    <>
      {periods
        .filter((ms) => ms !== shared?.periodMs)
        .map((ms) => (
          <Clock key={ms} value={clock(ms)} periodMs={ms} still={still} />
        ))}
      {act.snow === undefined ? (
        draw(groups)
      ) : (
        <>
          {draw(groups.slice(0, first))}
          <Animated.View
            style={[
              StyleSheet.absoluteFill,
              { opacity: nodeOf(act.snow, clock, (n) => 1 - n) },
            ]}
          >
            {draw(groups.slice(first, last + 1))}
          </Animated.View>
          <Snow alpha={act.snow} u={u} clock={clock} cream={paint.cream} />
          {draw(groups.slice(last + 1))}
        </>
      )}
    </>
  );
  return act.lift === undefined ? (
    <View style={{ width, height }}>{body}</View>
  ) : (
    <Animated.View
      style={[{ width, height }, styleOf(act.lift, [0, 0], u, clock)]}
    >
      {body}
    </Animated.View>
  );
};
