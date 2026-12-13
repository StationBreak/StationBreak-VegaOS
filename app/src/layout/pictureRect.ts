// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type { Insets } from "./screenFit";

// Where the live picture sits while the guide is up: the top-right of the safe area, 48% of its width, 16:9 (the Fire app's
// `ScreenLayout.pictureRect`, core/ui ScreenLayout.kt). Pure.

/** The fraction of the safe area's width the picture takes (Fire `PICTURE_WIDTH_FRACTION`). */
const PICTURE_WIDTH_FRACTION = 0.48;

export interface PictureRect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/** The picture's place on a `screenWidth` wide screen whose margins are `insets`. */
export function pictureRect(screenWidth: number, insets: Insets): PictureRect {
  const width =
    (screenWidth - insets.left - insets.right) * PICTURE_WIDTH_FRACTION;
  return {
    left: screenWidth - insets.right - width,
    top: insets.top,
    width,
    height: (width * 9) / 16,
  };
}
