// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
// One channel mark (the reference's core/ui mark/ChannelMark.kt): the channel's logo scaled to fit its box and centred,
// else its initials, bold and centred in the same box, with no tile. The tint (Light) draws the mono render in ink; with none (Dark) the colour render.
// Decorative: the channel name is read from the row.

import React from "react";
import { Image, View } from "react-native";
import { Text } from "../layout/Text";
import { guideText } from "../layout/typography";
import { variantForTint } from "./markFiles";
import { markSourceOf } from "./markSource";

/** The size of the box a mark is drawn in, in design pixels (50 by 28 dp at the guide's density of 2). */
export interface MarkBox {
  readonly width: number;
  readonly height: number;
}

export interface ChannelMarkProps {
  readonly markKey: string | null;
  readonly initials: string;
  readonly box: MarkBox;
  /** The initials' size in design pixels already scaled (the reference's 12 sp at density 2 is 24). */
  readonly fontSize: number;
  readonly color: string;
  /**
   * The ink the mark is tinted with (Fire `markTint`): the mono render drawn in this colour (Light), or null for the colour render as it is
   * (Dark).
   */
  readonly tint: string | null;
}

export const ChannelMark = React.memo(function ChannelMark(
  props: ChannelMarkProps,
): React.JSX.Element {
  const { markKey, initials, box, fontSize, color, tint } = props;
  // The render the theme needs (the mono one, tinted, on Light). A key with no mono render draws its colour render as it is, NOT tinted:
  // a tint on a colour image would flatten it to a silhouette.
  const mono = markSourceOf(markKey, variantForTint(tint));
  const source =
    mono ?? (tint === null ? null : markSourceOf(markKey, "colour"));
  const tinted = tint !== null && mono !== null;
  return (
    <View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      style={{
        width: box.width,
        height: box.height,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      {source !== null ? (
        <Image
          source={source}
          resizeMode="contain"
          style={{ width: box.width, height: box.height }}
          tintColor={tinted ? tint : undefined}
        />
      ) : (
        <Text
          numberOfLines={1}
          style={{ fontSize, ...guideText("700"), color }}
        >
          {initials}
        </Text>
      )}
    </View>
  );
});
