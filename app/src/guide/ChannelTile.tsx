// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
// The guide's channel cell (Fire `ChannelCell`, `tileLook` and `channelTile`, feature/guide/.../ui/GuideGrid.kt): a card tile with the number
// and mark, the band's stripe, the playing channel's bar, and the channel column's focus outline. Sizes are Fire's dp at two design pixels
// each, but for the number's box, widened so a four digit number fits and inset to clear the playing bar.

import React from "react";
import { StyleSheet, View } from "react-native";
import { Text } from "../layout/Text";
import { setFontFor, SET_TABULAR } from "../layout/setType";
import type { GuideColors } from "../layout/guideTheme";
import type { NumberBand } from "../channels/channelsModel";
import { ChannelMark } from "../marks/ChannelMark";
import { CELL_INSET } from "./guideCells";

// Past the playing bar (x 6 to 10): a four digit number fills its box.
const NUMBER_INSET = 8;
const NUMBER_WIDTH = 56;
const NUMBER_FONT = 22;
const NUMBER_GAP = 8;
// 50 by 28 dp; the channel box's mark is sized from these too (Guide.tsx).
export const MARK_WIDTH = 100;
export const MARK_HEIGHT = 56;
export const MARK_FONT = 24;
const PADDING = 4;
const TILE_GAP = 8;
/** Fire's 2 dp band divider. */
const DIVIDER_HEIGHT = 4;

/** The tile's width, and the column's: the tile and the gap to the first cell (the clock stands over it too). */
export const TILE_WIDTH =
  2 * PADDING + NUMBER_INSET + NUMBER_WIDTH + NUMBER_GAP + MARK_WIDTH;
export const CHANNEL_COLUMN_WIDTH = TILE_WIDTH + TILE_GAP;

export interface ChannelTileProps {
  readonly number: number;
  readonly name: string;
  readonly markKey: string | null;
  readonly initials: string;
  /** The stripe's band; null for none (Adults). */
  readonly stripe: NumberBand | null;
  /** The band that starts at this row, under another visible one; else null. */
  readonly divider: NumberBand | null;
  /** The channel live TV is on. */
  readonly playing: boolean;
  /** A programme on this row holds the focus. */
  readonly rowFocused: boolean;
  /** The focus is on this tile. */
  readonly focused: boolean;
  readonly height: number;
  readonly colors: GuideColors;
  readonly s: (px: number) => number;
}

export function ChannelTile(props: ChannelTileProps): React.JSX.Element {
  const { number, playing, rowFocused, stripe, divider, colors, s } = props;
  const lit = playing || rowFocused;
  return (
    <View
      accessible
      // Fire's `stateDescription` "Playing" (`guide_playing`).
      accessibilityLabel={`${number} ${props.name}${playing ? ", Playing" : ""}`}
      style={{
        flexDirection: "row",
        alignItems: "center",
        width: s(TILE_WIDTH),
        height: props.height,
        marginRight: s(TILE_GAP),
        paddingHorizontal: s(PADDING),
        borderRadius: s(4),
        backgroundColor: colors.card,
      }}
    >
      {stripe !== null && (
        <View
          testID="guide-tile-stripe"
          style={{
            position: "absolute",
            left: 0,
            top: 0,
            bottom: 0,
            width: s(6),
            borderRadius: s(4),
            backgroundColor: colors.band[stripe],
          }}
        />
      )}
      {divider !== null && (
        // Centred on the boundary with the row above, which is the cells' inset over the tile.
        <View
          testID="guide-band-divider"
          style={{
            position: "absolute",
            left: 0,
            top: -s(CELL_INSET + DIVIDER_HEIGHT / 2),
            width: s(TILE_WIDTH),
            height: s(DIVIDER_HEIGHT),
            backgroundColor: colors.band[divider],
          }}
        />
      )}
      <View
        testID="guide-tile-line"
        style={[
          StyleSheet.absoluteFill,
          {
            borderWidth: s(2),
            borderRadius: s(4),
            borderColor: rowFocused ? colors.keyCapStroke : colors.line,
          },
        ]}
      />
      {playing && (
        <View
          testID="guide-tile-playing"
          style={{
            position: "absolute",
            left: s(6),
            top: s(6),
            bottom: s(6),
            width: s(4),
            borderRadius: s(2),
            backgroundColor: colors.textPrimary,
          }}
        />
      )}
      <Text
        numberOfLines={1}
        style={{
          width: s(NUMBER_WIDTH),
          marginLeft: s(NUMBER_INSET),
          textAlign: "right",
          marginRight: s(NUMBER_GAP),
          fontSize: s(NUMBER_FONT),
          fontFamily: setFontFor("Jost", "500"),
          ...SET_TABULAR,
          color: lit ? colors.textPrimary : colors.textSecondary,
        }}
      >
        {number}
      </Text>
      <ChannelMark
        markKey={props.markKey}
        initials={props.initials}
        box={{ width: s(MARK_WIDTH), height: s(MARK_HEIGHT) }}
        fontSize={s(MARK_FONT)}
        color={colors.textPrimary}
        tint={colors.markTint}
      />
      {props.focused && (
        <View
          testID="guide-tile-focus"
          style={[
            StyleSheet.absoluteFill,
            {
              borderWidth: s(4),
              borderRadius: s(6),
              borderColor: colors.focusFill,
            },
          ]}
        />
      )}
    </View>
  );
}
