// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React from "react";
import { View } from "react-native";
import { Text } from "../layout/Text";
import { BandFlag } from "../layout/BandFlag";
import { bandFlagText, numberBandOf } from "../channels/channelsModel";
import type { GuideColors } from "../layout/guideTheme";
import { StanIcon } from "../stan/StanIcon";
import { STAN_VOICE } from "../stan/stanStyle";

// The details panel's channel line (Fire `ChannelLineRow`, GuideChannelLine.kt): the station bug (Stan's head and "StationBreak" in Ranchers), the
// "number · name" line, then the number's band flag, so the number says what it is for. The bug keeps its size and is decoration; the line beside
// it is what is cut short.

/** Fire `guide_station_bug`. */
export const STATION_BUG_TEXT = "StationBreak";

export function ChannelLine({
  line,
  number,
  colors,
  s,
}: {
  readonly line: string;
  readonly number: number | null;
  readonly colors: GuideColors;
  readonly s: (px: number) => number;
}) {
  const band = numberBandOf(number);
  return (
    <View style={{ flexDirection: "row", alignItems: "center" }}>
      <View
        testID="station-bug"
        accessible={false}
        importantForAccessibility="no-hide-descendants"
        style={{
          flexDirection: "row",
          alignItems: "center",
          // Fire `StationBug`: a 16 dp icon, 6 dp to its 13 sp words, 10 dp after.
          marginRight: s(20),
        }}
      >
        <StanIcon size={s(32)} />
        <Text
          numberOfLines={1}
          style={{
            marginLeft: s(12),
            fontSize: s(26),
            lineHeight: s(32),
            fontFamily: STAN_VOICE.fontFamily,
            color: colors.textPrimary,
          }}
        >
          {STATION_BUG_TEXT}
        </Text>
      </View>
      <Text
        testID="panel-channel"
        numberOfLines={1}
        style={{
          flexShrink: 1,
          fontSize: s(22),
          color: colors.textSecondary,
        }}
      >
        {line}
      </Text>
      {band !== null && (
        <View style={{ marginLeft: s(20) }}>
          <BandFlag
            text={bandFlagText(band)}
            accent={colors.band[band]}
            color={colors.textSecondary}
            s={s}
          />
        </View>
      )}
    </View>
  );
}
