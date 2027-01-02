// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// Stan's body in parts, as the Fire app draws it (`StanShapes.kt`, `StanPoses.kt`, v1.0.0): a `Look` (which legs, ears, arms, eyes and mouths he has)
// becomes `Layer`s, back to front, each one a list of shapes for react-native-svg. A layer is what moves as one thing (an ear, an arm, the eyes, the
// pupils, a mouth, the cap), so `Stan.tsx` can give it its own native-driver view. Coordinates are Fire's own, in a 600 x 520 box starting at
// (-290, -320); his cabinet is 240 x 180 centred on 0,0. Colours are tokens (`StanToken`), resolved by `stanStyle.ts`. Only Svg, Path, Circle, Ellipse,
// Rect, Text, G and ClipPath are used: Amazon's list of what Vega's react-native-svg lacks is Polygon, Polyline, TextPath, Symbol, Pattern, Marker and
// ForeignObject. Not in a layer: the ground (the screen is his ground).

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
      /** Outlined at this width instead of filled. */
      readonly ring?: number;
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
      /** Outlined in this colour at this width. */
      readonly edge?: { readonly color: StanToken; readonly width: number };
    }
  | {
      readonly kind: "glyph";
      readonly text: string;
      readonly x: number;
      readonly y: number;
      readonly size: number;
      readonly color: StanToken;
      readonly anchor: "start" | "middle";
    }
  /** The parts turned `deg` degrees about (px, py): Fire's `StanPush`. */
  | {
      readonly kind: "turn";
      readonly deg: number;
      readonly px: number;
      readonly py: number;
      readonly parts: readonly StanPart[];
    }
  /** The parts clipped to the path `d`: Fire's `StanClip`. */
  | {
      readonly kind: "clip";
      readonly id: string;
      readonly d: string;
      readonly parts: readonly StanPart[];
    }
  /** The jade bezel round his screen (`set/StanBezel.tsx`): `Stan` picks its size. */
  | { readonly kind: "bezel" };

/** The art's view box: x, y, width, height. */
export const STAN_VIEW_BOX = { x: -290, y: -320, width: 600, height: 520 };

/** His height in his own units, ear tips to feet: what the bezel's size rule measures (Fire `StanBezel.FIGURE_HEIGHT`). */
export const STAN_FIGURE_HEIGHT = 360;

const stroke = (d: string, color: StanToken, width = 10): StanPart => ({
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
  ring?: number,
): StanPart => ({ kind: "disc", cx, cy, r, color, ring });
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
  edge?: { color: StanToken; width: number },
): StanPart => ({ kind: "box", x, y, w, h, rx, color, edge });
const turn = (
  deg: number,
  px: number,
  py: number,
  ...parts: StanPart[]
): StanPart => ({ kind: "turn", deg, px, py, parts });

/** Fire's `r1`: to one decimal. */
const r1 = (v: number) => Math.round(v * 10) / 10;

/** What Stan is made of at rest (Fire's `StanState`, less what moves: that is `stanActs.ts`). */
export interface Look {
  /** "rise" is "stand" with the legs and the feet as layers of their own, for the opening's legs that grow. */
  readonly legs: "stand" | "sit" | "kick" | "rise";
  readonly ears: "rabbit" | "droop" | "zig";
  readonly arms:
    "rest" | "bear" | "tune" | "shrug" | "cheer" | "flail" | "wave";
  readonly eyes: "open" | "happy" | "sleep" | "x";
  /** More eyes, each a layer of its own (`eyes.<kind>`) for a scene to swap in: the opening's sleeping, waking and happy faces. */
  readonly eyesAlso?: readonly ("happy" | "sleep")[];
  /** Where the pupils rest from the middle of the eyes: up and to the right, at the aerial. */
  readonly gaze?: readonly [number, number];
  /** Each is a layer of its own (`mouth.<kind>`), so a scene can swap them; "talk" is the O of a line being said, "o" the sleeper's. */
  readonly mouths: readonly (
    "smile" | "small" | "tongue" | "flat" | "o" | "talk" | "wavy"
  )[];
  readonly brows?: boolean;
  readonly cheeks?: boolean;
  readonly cap?: boolean;
  readonly bear?: boolean;
  /** The orange "?" over his head (the no-signal scene). */
  readonly question?: boolean;
  /** The plaster across the corner of his cabinet. */
  readonly bandage?: boolean;
  /** Three puffs of smoke rising off his bent ear. */
  readonly smoke?: boolean;
}

export interface Layer {
  /** What a move is addressed to: earL, earR, cap, armL, armR, body, eyes, pupils, brows, mouth.<kind>, cheeks, bear, question. */
  readonly id: string;
  readonly parts: readonly StanPart[];
}

/** Where each layer turns or scales from, in the art's units. */
export const ORIGINS: Readonly<Record<string, readonly [number, number]>> = {
  earL: [-6, -96],
  earR: [6, -96],
  cap: [-86, -78],
  armL: [-116, 0],
  armR: [116, -10],
  eyes: [-28, -14],
  "mouth.o": [-28, 28],
  legs: [0, 86],
  question: [0, -150],
  legR: [55, 86],
  "mouth.wavy": [-27, 30],
  smoke0: [92, -214],
  smoke1: [92, -214],
  smoke2: [92, -214],
};

// Ears: Fire's `earTipX/Y` (a base on the cabinet's top edge, so many degrees from upright, so long).
const EARS = {
  left: { bx: -6, deg: -34.3, len: 99.3 },
  right: { bx: 6, deg: 30, len: 104 },
} as const;
const tip = (e: { bx: number; deg: number; len: number }) =>
  [
    r1(e.bx + e.len * Math.sin((e.deg * Math.PI) / 180)),
    r1(-96 - e.len * Math.cos((e.deg * Math.PI) / 180)),
  ] as const;
const TIP_L = tip(EARS.left);
const TIP_R = tip(EARS.right);

/**
 * How many degrees the tuning arm turns about its shoulder for each degree the right ear turns: the hand holds the ear's tip, so it goes where
 * the tip goes (Fire redraws the arm to the tip; here the arm turns whole, which is close for the few degrees the ear jiggles).
 */
export const ARM_FOLLOWS_EAR = (() => {
  const a = (EARS.right.deg * Math.PI) / 180;
  const [sx, sy] = [TIP_R[0] + 20 - 116, TIP_R[1] + 10];
  const [dx, dy] = [EARS.right.len * Math.cos(a), EARS.right.len * Math.sin(a)];
  return (sx * dy - sy * dx) / (sx * sx + sy * sy);
})();

const arm = (d: string, x: number, y: number): StanPart[] => [
  stroke(d, "cream"),
  disc(x, y, 12, "cream"),
];

function ears(look: Look): Layer[] {
  if (look.ears === "zig") {
    // The right ear is bent, and does not move (Fire `Ears.Zig`); the left is the rabbit's.
    return [
      ears({ ...look, ears: "rabbit" })[0],
      {
        id: "earR",
        parts: [
          stroke("M6 -96 L42 -138 L20 -156 L60 -188", "cream", 9),
          disc(60, -188, 9, "accent"),
        ],
      },
    ];
  }
  if (look.ears === "droop") {
    return [
      {
        id: "earL",
        parts: [
          stroke("M-6 -96 Q-58 -152 -104 -120", "cream", 9),
          disc(-104, -120, 9, "accent"),
        ],
      },
      {
        id: "earR",
        parts: [
          stroke("M6 -96 Q58 -152 104 -118", "cream", 9),
          disc(104, -118, 9, "accent"),
        ],
      },
    ];
  }
  return [
    {
      id: "earL",
      parts: [
        stroke(`M-6 -96 L${TIP_L[0]} ${TIP_L[1]}`, "cream", 9),
        disc(TIP_L[0], TIP_L[1], 9, "accent"),
      ],
    },
    {
      id: "earR",
      parts: [
        stroke(`M6 -96 L${TIP_R[0]} ${TIP_R[1]}`, "cream", 9),
        disc(TIP_R[0], TIP_R[1], 9, "accent"),
      ],
    },
  ];
}

const CAP =
  "M-42 -100 C-44 -142 -100 -178 -150 -152 C-172 -140 -184 -108 -184 -76 C-172 -104 -160 -122 -142 -120 C-130 -118 -128 -88 -130 -56 Z";

const cap: Layer = {
  id: "cap",
  parts: [
    shape(CAP, "accent"),
    {
      kind: "clip",
      id: "stanCap",
      d: CAP,
      parts: [
        stroke("M-150 -74 L-30 -132", "cream", 11),
        stroke("M-160 -110 L-50 -162", "cream", 11),
        stroke("M-200 -112 L-150 -160", "cream", 11),
      ],
    },
    disc(-184, -62, 16, "cream"),
  ],
};

function arms(look: Look): Layer[] {
  switch (look.arms) {
    case "rest":
      return [
        { id: "armL", parts: arm("M-116 10 Q-150 40 -128 76", -126, 78) },
        { id: "armR", parts: arm("M116 10 Q150 40 128 76", 126, 78) },
      ];
    case "bear":
      // The right arm holds the teddy, in front of the cabinet (see `bear`).
      return [
        { id: "armL", parts: arm("M-116 10 Q-150 40 -128 76", -126, 78) },
      ];
    case "tune": {
      const [rx, ry] = TIP_R;
      const [hx, hy] = [rx + 20, ry];
      return [
        { id: "armL", parts: arm("M-116 10 Q-166 22 -130 52", -128, 54) },
        {
          id: "armR",
          parts: [
            ...arm(
              `M116 -10 Q190 -60 ${r1(hx + 74)} ${r1(hy + 46)} Q${r1(hx + 54)} ${r1(hy + 10)} ${hx} ${hy}`,
              hx,
              hy,
            ),
            // The two tuning marks by the tip.
            stroke(
              `M${rx - 24} ${ry - 26} Q${rx - 12} ${ry - 38} ${rx + 2} ${ry - 34}`,
              "accent",
              6,
            ),
            stroke(
              `M${rx - 30} ${ry - 10} Q${rx - 34} ${ry - 24} ${rx - 26} ${ry - 34}`,
              "accent",
              6,
            ),
          ],
        },
      ];
    }
    case "shrug":
      return [
        { id: "armL", parts: arm("M-116 0 Q-160 -4 -176 -46", -177, -50) },
        { id: "armR", parts: arm("M116 0 Q160 -4 176 -46", 177, -50) },
      ];
    case "flail":
      return [
        { id: "armL", parts: arm("M-116 0 Q-170 -30 -160 -82", -160, -86) },
        { id: "armR", parts: arm("M116 10 Q160 44 178 2", 179, -2) },
      ];
    case "wave": {
      // The right hand raised, at the middle of its wave (Fire `wave`: x 170 + 14 sin w, y -74 + 5 cos 2w), with its two motion strokes.
      const [hx, hy] = [170, -69];
      return [
        { id: "armL", parts: arm("M-116 10 Q-160 30 -150 70", -150, 72) },
        {
          id: "armR",
          parts: [
            ...arm(`M116 0 Q165 -20 ${hx} ${hy + 4}`, hx, hy),
            stroke(
              `M${hx + 20} ${hy - 30} Q${hx + 30} ${hy - 18} ${hx + 26} ${hy - 4}`,
              "accent",
              6,
            ),
            stroke(
              `M${hx - 22} ${hy - 34} Q${hx - 30} ${hy - 22} ${hx - 24} ${hy - 8}`,
              "accent",
              6,
            ),
          ],
        },
      ];
    }
    case "cheer":
      return [
        { id: "armL", parts: arm("M-116 0 Q-156 -36 -150 -98", -150, -102) },
        { id: "armR", parts: arm("M116 0 Q156 -36 150 -98", 150, -102) },
      ];
  }
}

/** The right leg, kicking: Fire's `Legs.Kick` at its mean angle (43 degrees), which swings about the hip, shoe and all. */
const KICK = (() => {
  const a = (43 * Math.PI) / 180;
  const [ex, ey] = [r1(55 + 63 * Math.sin(a)), r1(86 + 63 * Math.cos(a))];
  return [
    stroke(`M55 86 L${ex} ${ey}`, "cream"),
    turn(-38, ex + 9, ey + 4, box(ex - 14, ey - 6, 46, 20, 10, "accent")),
  ];
})();

/** The standing legs, apart from the feet: the opening's grow by a stretch about the hip. */
const RISE_LEGS: readonly StanPart[] = [
  stroke("M-55 86 L-55 150", "cream"),
  stroke("M55 86 L55 150", "cream"),
];
const RISE_FEET: readonly StanPart[] = [
  box(-91, 146, 46, 20, 10, "accent"),
  box(45, 146, 46, 20, 10, "accent"),
];

function legs(look: Look): StanPart[] {
  if (look.legs === "rise") return [];
  if (look.legs === "kick") {
    return [
      stroke("M-55 86 L-55 150", "cream"),
      box(-91, 146, 46, 20, 10, "accent"),
    ];
  }
  if (look.legs === "sit") {
    return [
      stroke("M-30 86 L-33 116", "cream"),
      stroke("M30 86 L33 116", "cream"),
      turn(-8, -35, 127, box(-52, 104, 34, 46, 15, "accent")),
      turn(8, 35, 127, box(18, 104, 34, 46, 15, "accent")),
    ];
  }
  return [
    stroke("M-55 86 L-55 150", "cream"),
    stroke("M55 86 L55 150", "cream"),
    box(-91, 146, 46, 20, 10, "accent"),
    box(45, 146, 46, 20, 10, "accent"),
  ];
}

/** The head's knob, the cabinet, the bezel, the screen, the knobs and the speaker lines. */
const CABINET: readonly StanPart[] = [
  disc(0, -88, 22, "cream"),
  box(-120, -90, 240, 180, 36, "cream"),
  { kind: "bezel" },
  box(-100, -70, 144, 136, 30, "ink"),
  disc(82, -42, 13, "accent"),
  disc(82, -4, 13, "ink"),
  stroke("M68 34 L96 34", "ink", 5),
  stroke("M68 46 L96 46", "ink", 5),
  stroke("M68 58 L96 58", "ink", 5),
];

const EYE_XS = [-58, 2] as const;

function eyes(look: Look): Layer[] {
  if (look.eyes === "x") {
    return [
      {
        id: "eyes",
        parts: EYE_XS.map((x) =>
          stroke(
            `M${x - 11} -25 L${x + 11} -3 M${x + 11} -25 L${x - 11} -3`,
            "cream",
            7,
          ),
        ),
      },
    ];
  }
  if (look.eyes === "open") {
    return [
      { id: "eyes", parts: EYE_XS.map((x) => oval(x, -14, 12, 16, "cream")) },
      {
        id: "pupils",
        parts: EYE_XS.map((x) =>
          disc(
            x + (look.gaze?.[0] ?? 0),
            -14 + (look.gaze?.[1] ?? 0),
            6,
            "ink",
          ),
        ),
      },
    ];
  }
  // Happy arches up, asleep arches down.
  const [dip, y] = look.eyes === "happy" ? [-28, -8] : [2, -16];
  return [
    {
      id: "eyes",
      parts: EYE_XS.map((x) =>
        stroke(`M${x - 14} ${y} Q${x} ${dip} ${x + 14} ${y}`, "cream", 7),
      ),
    },
  ];
}

const MOUTHS: Readonly<Record<Look["mouths"][number], readonly StanPart[]>> = {
  smile: [stroke("M-52 18 Q-28 44 -4 18", "cream", 7)],
  small: [stroke("M-48 22 Q-28 40 -8 22", "cream", 7)],
  tongue: [
    stroke("M-46 24 Q-28 36 -10 24", "cream", 7),
    disc(-11, 31, 7, "accent"),
  ],
  flat: [stroke("M-46 32 L-12 26", "cream", 7)],
  // The sleeper's O is drawn at his mean size (6.5) and breathes by scale; a line being said is 9.
  o: [disc(-28, 28, 6.5, "cream", 6)],
  talk: [disc(-28, 28, 9, "cream", 6)],
  // Drawn at its widest (Fire's `wob` of 12); the wobble squeezes it by scale, through flat to the other way up.
  wavy: [
    stroke("M-54 30 Q-45 18 -36 30 Q-27 42 -18 30 Q-9 18 0 30", "cream", 7),
  ],
};

/** The teddy under his arm, in front of the cabinet, and the arm that holds it. */
function bear(): Layer {
  const [bx, by] = [142, 92];
  const limbs = [
    [-15, -56, 9],
    [15, -56, 9],
    [0, -40, 21],
    [-20, 0, 9],
    [20, 0, 9],
    [-15, 28, 10],
    [15, 28, 10],
  ].map(([dx, dy, r]) => disc(bx + dx, by + dy, r, "grey"));
  return {
    id: "bear",
    parts: [
      ...limbs,
      oval(bx, by + 6, 22, 26, "grey"),
      oval(bx, by - 33, 9, 7, "cream"),
      disc(bx, by - 36, 3, "ink"),
      disc(bx - 8, by - 45, 2.6, "ink"),
      disc(bx + 8, by - 45, 2.6, "ink"),
      shape(
        `M${bx} ${by - 17} L${bx - 12} ${by - 24} L${bx - 12} ${by - 10} Z M${bx} ${by - 17} L${bx + 12} ${by - 24} L${bx + 12} ${by - 10} Z`,
        "accent",
      ),
      ...arm("M116 2 Q186 14 184 70 Q182 102 160 104", 158, 104),
    ],
  };
}

/** Stan's layers for `look`, back to front: ears, cap, arms, the cabinet (with the legs), eyes, pupils, brows, mouths, cheeks, the teddy, the "?". */
export function layersOf(look: Look): Layer[] {
  const question: Layer = {
    id: "question",
    parts: [
      {
        kind: "glyph",
        text: "?",
        x: 0,
        y: -150,
        size: 96,
        color: "accent",
        anchor: "middle",
      },
    ],
  };
  const brows: Layer = {
    id: "brows",
    parts: [
      stroke("M-72 -42 L-46 -46", "cream", 6),
      stroke("M-10 -52 L16 -42", "cream", 6),
    ],
  };
  const cheeks: Layer = {
    id: "cheeks",
    parts: [disc(-86, 12, 9, "accent"), disc(30, 12, 9, "accent")],
  };
  const bandage = (deg: number) =>
    turn(
      deg,
      -104,
      -76,
      box(-128, -84, 48, 16, 5, "grey", { color: "ink", width: 3 }),
    );
  // A puff rises 90 units as it grows from 12 to 30 across (Fire's smoke); its moves are in `stanActs.ts`.
  const smoke = [0, 1, 2].map((i): Layer => ({
    id: `smoke${i}`,
    parts: [disc(92, -214, 12, "grey")],
  }));
  return [
    ...(look.legs === "kick" ? [{ id: "legR", parts: KICK }] : []),
    ...ears(look),
    ...(look.cap ? [cap] : []),
    ...arms(look),
    ...(look.legs === "rise"
      ? [
          { id: "legs", parts: RISE_LEGS },
          { id: "feet", parts: RISE_FEET },
        ]
      : []),
    { id: "body", parts: [...legs(look), ...CABINET] },
    ...eyes(look),
    ...(look.eyesAlso ?? []).flatMap((kind) =>
      eyes({ ...look, eyes: kind }).map((l) => ({
        ...l,
        id: `${l.id}.${kind}`,
      })),
    ),
    ...(look.brows ? [brows] : []),
    ...look.mouths.map((m) => ({ id: `mouth.${m}`, parts: MOUTHS[m] })),
    ...(look.cheeks ? [cheeks] : []),
    ...(look.bear ? [bear()] : []),
    ...(look.bandage
      ? [{ id: "bandage", parts: [bandage(45), bandage(-45)] }]
      : []),
    ...(look.question ? [question] : []),
    ...(look.smoke ? smoke : []),
  ];
}
