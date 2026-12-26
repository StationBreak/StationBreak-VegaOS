// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The top of the builder's pages, which does not scroll: the heading (Fire `Header`), the channel they are of over
// `children` (the three steps, or "Edit" on the sheet), then what the save came to and what is wrong (Fire
// `Notices`).

import React from "react";
import { StyleSheet, View } from "react-native";
import { Text } from "../layout/Text";
import type { GuideColors } from "../layout/guideTheme";
import { useScaledStyles } from "../layout/useScaledStyles";

export function BuilderHead(props: {
  readonly title: string;
  readonly children: React.ReactNode;
  readonly notices: readonly (string | null)[];
}): React.JSX.Element {
  const styles = useScaledStyles(stylesFor);
  return (
    <View>
      <Text numberOfLines={1} style={styles.title}>
        {props.title}
      </Text>
      {props.children}
      {props.notices.map((notice, i) =>
        notice === null ? null : (
          <Text
            key={i}
            aria-live="polite"
            numberOfLines={2}
            style={styles.notice}
          >
            {notice}
          </Text>
        ),
      )}
    </View>
  );
}

const stylesFor = (c: GuideColors, dp: (n: number) => number) =>
  StyleSheet.create({
    title: { color: c.textPrimary, fontSize: dp(22) },
    notice: { color: c.textSecondary, fontSize: dp(14) },
  });
