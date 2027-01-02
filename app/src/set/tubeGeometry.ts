// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The two moulded jadeite picture tubes of "The set" (stationbreaktv at cf592f27: core/ui TubeKind.kt and
// docs/design/the-set-r8/assets/tube/tube-manifest.json). Lengths are design pixels of a 1920-wide screen. The frame images are one image pixel to a design pixel.

export interface TubeGeometry {
  /** The tube's own box, which layout sees. The moulding's shadow spills `shadowPad` outside it. */
  readonly outerWidth: number;
  readonly outerHeight: number;
  readonly shadowPad: number;
  /** The picture opening, in the outer box. */
  readonly openingX: number;
  readonly openingY: number;
  readonly openingWidth: number;
  readonly openingHeight: number;
  /** The opening is a rounded rectangle of this corner radius whose edges bow out by these control distances. */
  readonly corner: number;
  readonly bulgeX: number;
  readonly bulgeY: number;
}

export const TUBES = {
  /** The guide's Now Playing tube. */
  guide: {
    outerWidth: 686,
    outerHeight: 416,
    shadowPad: 56,
    openingX: 29,
    openingY: 24,
    openingWidth: 628,
    openingHeight: 363,
    corner: 51,
    bulgeX: 9.5,
    bulgeY: 7.5,
  },
  /** The full-screen slate tube. */
  slate: {
    outerWidth: 1760,
    outerHeight: 910,
    shadowPad: 100,
    openingX: 52.2,
    openingY: 43.2,
    openingWidth: 1655.6,
    openingHeight: 814.6,
    corner: 91.8,
    bulgeX: 17.1,
    bulgeY: 13.5,
  },
} as const satisfies Record<string, TubeGeometry>;

export type TubeKind = keyof typeof TUBES;

/** The size of a frame image: the outer box plus the shadow on every side. */
export const tubeImageSize = (t: TubeGeometry) => ({
  width: t.outerWidth + 2 * t.shadowPad,
  height: t.outerHeight + 2 * t.shadowPad,
});

/**
 * The opening's bounding box in the outer box: the opening grown by the reach of its bowed edges (a curve reaches half its control
 * distance). The moulding is opaque everywhere in this box outside the pillow outline, so content sized to it needs no clip.
 */
export function tubeBounds(t: TubeGeometry) {
  const reachX = Math.ceil(t.bulgeX / 2);
  const reachY = Math.ceil(t.bulgeY / 2);
  return {
    left: t.openingX - reachX,
    top: t.openingY - reachY,
    width: t.openingWidth + 2 * reachX,
    height: t.openingHeight + 2 * reachY,
  };
}
