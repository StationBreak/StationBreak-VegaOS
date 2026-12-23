// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// What a channel holds, drawn (Fire `ChannelHoldingsLines`): the hours line, then the list's label and names. The guide's
// channel box and the properties sheet both draw these, so they cannot word it two ways.

import React from "react";
import { View } from "react-native";
import { Text } from "../layout/Text";
import type { ChannelHoldings } from "@stationbreak/core";
import { holdingsLine, holdingsList } from "./holdings";

export interface HoldingsStyle {
  readonly s: (px: number) => number;
  readonly primary: string;
  readonly secondary: string;
}

export function HoldingsHours(
  props: HoldingsStyle & { readonly held: ChannelHoldings },
) {
  return (
    <Text
      numberOfLines={1}
      style={{ fontSize: props.s(22), color: props.secondary }}
    >
      {holdingsLine(props.held)}
    </Text>
  );
}

/** The label and the names; nothing when no title could be named. */
export function HoldingsList(
  props: HoldingsStyle & { readonly held: ChannelHoldings },
) {
  const list = holdingsList(props.held);
  if (list === null) return null;
  return (
    <View style={{ rowGap: props.s(4) }}>
      <Text style={{ fontSize: props.s(22), color: props.secondary }}>
        {list.label}
      </Text>
      <Text
        numberOfLines={2}
        style={{
          fontSize: props.s(26),
          lineHeight: props.s(30),
          color: props.primary,
        }}
      >
        {list.names}
      </Text>
    </View>
  );
}
