// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
// One channel mark (the reference's core/ui mark/ChannelMark.kt): the channel's logo scaled to fit its box and centred,
// else its initials, bold and centred in the same box, with no tile. Dark only here, so the colour render with no tint.
// Decorative: the channel name is read from the row.

import React from "react";
import { Image, Text, View } from "react-native";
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
}

export const ChannelMark = React.memo(function ChannelMark(
  props: ChannelMarkProps,
): React.JSX.Element {
  const { markKey, initials, box, fontSize, color } = props;
  const source = markSourceOf(markKey, variantForTint(null));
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
        />
      ) : (
        <Text numberOfLines={1} style={{ fontSize, fontWeight: "700", color }}>
          {initials}
        </Text>
      )}
    </View>
  );
});
