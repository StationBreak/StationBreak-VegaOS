// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The heading of the builder's pages (Fire `Header`): the channel they are of, over `children`: the three steps, or
// "Edit" on the sheet.

import React from "react";
import { StyleSheet, View } from "react-native";
import { Text } from "../layout/Text";
import type { GuideColors } from "../layout/guideTheme";
import { useScaledStyles } from "../layout/useScaledStyles";

export function BuilderHead(props: {
  readonly title: string;
  readonly children: React.ReactNode;
}): React.JSX.Element {
  const styles = useScaledStyles(stylesFor);
  return (
    <View>
      <Text numberOfLines={1} style={styles.title}>
        {props.title}
      </Text>
      {props.children}
    </View>
  );
}

const stylesFor = (c: GuideColors, dp: (n: number) => number) =>
  StyleSheet.create({ title: { color: c.textPrimary, fontSize: dp(22) } });
