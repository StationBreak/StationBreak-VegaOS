// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { StarterCatalog, type Lineup } from "@stationbreak/core";
import React from "react";
import { StyleSheet, View, type ViewStyle } from "react-native";
import {
  channelIdentityOf,
  channelTagsOf,
  tagLineOf,
} from "../guide/channelBox";
import { MARK_FONT, MARK_HEIGHT, MARK_WIDTH } from "../guide/ChannelTile";
import { sheetEdgeLine } from "../layout/fitLayout";
import { useGuideColors } from "../layout/GuideThemeContext";
import { SHEET_SCRIM } from "../layout/guideTheme";
import { useSafeInsets } from "../layout/ScreenFitContext";
import { Text } from "../layout/Text";
import { guideFigures, guideText } from "../layout/typography";
import { ChannelMark } from "../marks/ChannelMark";
import { markInitialsOf } from "../marks/markInitials";
import {
  choiceText,
  panelChoices,
  reasonText,
  shelfText,
  type ChannelRow,
  type ChannelsScreen,
} from "./channelsModel";

// The properties sheet of one channel (Fire `ChannelPropertiesSheet`, #631): who it is, whether it is on the air, and
// the row's actions, on a right sheet over the dimmed list or the guide. Fire's "What it plays", "How it runs" and "What it holds"
// blocks are not ported (docs/parity.md).

// "Dec 22, 2026" in the device's zone (Fire's medium date), from the engine's own "Tue Dec 22 2026".
function dateText(ms: number): string {
  const [, month, day, year] = new Date(ms).toDateString().split(" ");
  return `${month} ${Number(day)}, ${year}`;
}

/**
 * The status line: the state, then why (Fire `Status`). `gettingReady`: switched on since the screen opened, so no day
 * is planned for it yet and nothing can be said of today's guide.
 */
export function statusLine(
  row: ChannelRow,
  onSinceMs: number,
  gettingReady: boolean,
): string {
  let parts: readonly string[];
  if (row.group === "on") {
    const why = reasonText(row.reason);
    // Any reason means it does not air, also one this port has no words for.
    let today = "in today's guide";
    if (row.reason !== null) {
      today =
        why === "" ? "not in today's guide" : `not in today's guide: ${why}`;
    }
    parts = [
      `On since ${dateText(onSinceMs)}`,
      gettingReady ? "Getting ready" : today,
    ];
  } else if (row.group === "shelf") {
    parts = ["Not switched on", shelfText(row.shelfReason)];
  } else {
    parts = ["Off", "you switched it off"];
  }
  return parts.filter((p) => p !== "").join("  \u00B7  ");
}

export function ChannelPropertiesSheet(props: {
  readonly screen: ChannelsScreen;
  /** The lineup the screen opened over, the one today's days were planned from. */
  readonly planned: Lineup;
  /** Why the last change did nothing or was not saved: the screen's own lines, which the sheet's scrim would hide. */
  readonly notes: readonly (string | null | undefined)[];
  readonly s: (px: number) => number;
  /** The ring of a choice, focused or not (the Channels screen's own). */
  readonly choiceStyle: (focused: boolean) => ViewStyle;
}): React.JSX.Element | null {
  const { screen, planned, notes, s, choiceStyle } = props;
  const colors = useGuideColors();
  const insets = useSafeInsets();
  const channel = screen.lineup.channels.find(
    (c) => c.id.value === screen.about,
  );
  const row = screen.rows[screen.rowIndex.get(screen.about ?? "") ?? -1];
  if (channel === undefined || row === undefined) return null;
  const wasOn = planned.channels.some(
    (c) => c.id.value === screen.about && c.state === "on",
  );

  const identity = channelIdentityOf(channel, StarterCatalog);
  // The kind first, then the kids tag (Fire's order here; the guide's channel box has them the other way round).
  const tags =
    identity === null
      ? ["CAN'T BE READ"]
      : [...channelTagsOf(identity)].reverse();
  const tagLine = identity === null ? null : tagLineOf(identity);
  // A panel open over the sheet has the keys: the sheet's own choices show without a focus until it goes.
  const covered = screen.panel !== null;
  const choices = panelChoices({ ...screen, panel: null });
  const small = { fontSize: s(28), color: colors.textSecondary };
  const body = { fontSize: s(32), color: colors.textPrimary };
  // Fire `sheetGround`: the safe inset, never under the 16 dp gutter, outside 364 dp (380 less that gutter).
  const edge = Math.max(insets.right, s(32));

  return (
    <View
      testID="channel-properties"
      style={[StyleSheet.absoluteFillObject, { backgroundColor: SHEET_SCRIM }]}
    >
      <View
        style={[
          {
            position: "absolute",
            right: 0,
            top: 0,
            bottom: 0,
            backgroundColor: colors.sheet,
            width: s(728) + edge,
            paddingRight: edge,
            paddingLeft: s(32),
            paddingTop: insets.top,
            paddingBottom: insets.bottom,
            rowGap: s(20),
          },
          sheetEdgeLine(s, colors, "Left"),
        ]}
      >
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            columnGap: s(24),
          }}
        >
          <ChannelMark
            markKey={row.markKey}
            initials={markInitialsOf(row.name)}
            box={{ width: s(MARK_WIDTH), height: s(MARK_HEIGHT) }}
            fontSize={s(MARK_FONT)}
            color={colors.textPrimary}
            tint={colors.markTint}
          />
          <View style={{ flexShrink: 1 }}>
            <Text style={{ ...small, ...guideFigures("400") }}>
              {row.number === null ? "NOT NUMBERED" : `CHANNEL ${row.number}`}
            </Text>
            <Text
              numberOfLines={1}
              style={{ ...body, fontSize: s(40), ...guideText("600") }}
            >
              {row.name}
            </Text>
          </View>
        </View>
        <View style={{ flexDirection: "row", columnGap: s(20) }}>
          {tags.map((tag, at) => (
            <Text
              key={tag}
              style={[small, at > 0 && { color: colors.highlight }]}
            >
              {tag}
            </Text>
          ))}
        </View>
        {tagLine?.personality === true && (
          <Text style={[small, { fontStyle: "italic" }]}>
            {`\u201C${tagLine.text}\u201D`}
          </Text>
        )}
        <View style={{ flex: 1 }}>
          <Text accessibilityLiveRegion="polite" numberOfLines={3} style={body}>
            {statusLine(row, Number(channel.onSinceMs), !wasOn)}
          </Text>
          {notes.map((note, at) =>
            note ? (
              <Text key={at} accessibilityLiveRegion="polite" style={small}>
                {note}
              </Text>
            ) : null,
          )}
        </View>
        <View style={{ rowGap: s(8) }}>
          {choices.map((choice, at) => (
            <Text
              key={choice}
              accessibilityState={{
                selected: !covered && at === screen.choice,
              }}
              style={[
                body,
                guideText("500"),
                choiceStyle(!covered && at === screen.choice),
              ]}
            >
              {choiceText(choice)}
            </Text>
          ))}
        </View>
        {/* Fire draws this one as a plain line, not a key cap. */}
        <Text style={small}>
          {screen.toGuide
            ? "BACK  Return to the guide"
            : "BACK  Return to Channels"}
        </Text>
      </View>
    </View>
  );
}
