// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import {
  channelPropertiesOf,
  StarterCatalog,
  type ChannelDay,
  type ChannelHoldings,
  type ChannelProperties,
  type LineupChannel,
} from "@stationbreak/core";
import React, { useEffect, useRef, useState } from "react";
import {
  ScrollView,
  StyleSheet,
  View,
  type TextStyle,
} from "react-native";
import {
  channelIdentityOf,
  channelTagsOf,
  PLAYS_LEFTOVERS,
  tagLineOf,
} from "../guide/channelBox";
import { holdingsOfDay, type Describe } from "../guide/holdings";
import { HoldingsHours, HoldingsList } from "../guide/HoldingsLines";
import { MARK_FONT, MARK_HEIGHT, MARK_WIDTH } from "../guide/ChannelTile";
import { sheetEdgeLine } from "../layout/fitLayout";
import { SHEET_SCRIM } from "../layout/guideTheme";
import { useSafeInsets } from "../layout/ScreenFitContext";
import { Text } from "../layout/Text";
import { useGuideColors, useGuideTheme } from "../layout/GuideThemeContext";
import { SET_COLORS } from "../layout/setTheme";
import { SET_TABULAR, setFontFor, type SetWeight } from "../layout/setType";
import { ChannelMark } from "../marks/ChannelMark";
import { markInitialsOf } from "../marks/markInitials";
import {
  choiceText,
  panelChoices,
  shelfText,
  whyText,
  type ChannelRow,
  type ChannelsScreen,
  fromNewerApp,
  NEWER_APP_LINE,
} from "./channelsModel";
import type { ChannelLibrary } from "./channelSources";
import { playRows, runRows, sheetWords } from "./channelSheetText";

// The properties sheet of one channel (Fire `ChannelPropertiesSheet`, #631): who it is, whether it is on the air, and
// what it plays and holds, how it runs, and the row's actions, on a right sheet over the dimmed list or the guide.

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
    const why = whyText(row);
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

// The sheet's blocks, read once per channel; null until they are.
function useSheetRead(
  channel: LineupChannel | undefined,
  day: ChannelDay | undefined,
  describe: Describe | undefined,
  library: ChannelLibrary | undefined,
): SheetRead | null {
  const [read, setRead] = useState<(SheetRead & { id: string }) | null>(null);
  useEffect(() => {
    if (channel === undefined) return;
    let live = true;
    Promise.all([
      channelPropertiesOf(
        channel,
        StarterCatalog,
        sheetWords(day, describe, library),
      ),
      day && describe ? holdingsOfDay(day, describe) : null,
    ])
      .then(([properties, held]) => {
        if (live) setRead({ id: channel.id.value, properties, held });
      })
      // The readers answer for their own lookups; anything else leaves the loading line.
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [channel, day, describe, library]);
  return read?.id === channel?.id.value ? read : null;
}

interface SheetRead {
  readonly properties: ChannelProperties;
  readonly held: ChannelHoldings | null;
}

const uiFont = (weight: SetWeight) => setFontFor("PlusJakartaSans", weight);

/** The set's colours under the viewer's Appearance. */
function useSetColors() {
  return SET_COLORS[useGuideTheme().theme];
}

function Section(props: {
  readonly title: string;
  readonly s: (px: number) => number;
  readonly small: TextStyle;
  readonly children: React.ReactNode;
}) {
  return (
    <View style={{ rowGap: props.s(6) }}>
      <Text style={[props.small, { fontFamily: uiFont("500") }]}>
        {props.title.toUpperCase()}
      </Text>
      {props.children}
    </View>
  );
}

// A label beside its value, two lines at most (Fire `KeyValue`).
function Pair(props: {
  readonly label: string;
  readonly value: string;
  readonly s: (px: number) => number;
}) {
  const colors = useSetColors();
  const size = props.s(32);
  return (
    <View style={{ flexDirection: "row", columnGap: props.s(16) }}>
      <Text
        style={{
          width: props.s(232),
          fontFamily: uiFont("400"),
          fontSize: size,
          color: colors.textSecondary,
        }}
      >
        {props.label}
      </Text>
      <Text
        numberOfLines={2}
        style={{
          flex: 1,
          fontFamily: uiFont("400"),
          fontSize: size,
          color: colors.textPrimary,
        }}
      >
        {props.value}
      </Text>
    </View>
  );
}

function Holds(props: {
  readonly held: ChannelHoldings;
  readonly s: (px: number) => number;
}) {
  const colors = useSetColors();
  const drawn = {
    held: props.held,
    s: props.s,
    primary: colors.textPrimary,
    secondary: colors.textSecondary,
  };
  return (
    <>
      <HoldingsHours {...drawn} />
      <HoldingsList {...drawn} />
    </>
  );
}

export function ChannelPropertiesSheet(props: {
  readonly screen: ChannelsScreen;
  /** Why the last change did nothing or was not saved: the screen's own lines, which the sheet's scrim would hide. */
  readonly notes: readonly (string | null | undefined)[];
  readonly s: (px: number) => number;
  /** The box round a choice, focused or not (the Channels screen's own row box). */
  readonly choiceBox: (
    focused: boolean,
    line: React.ReactNode,
  ) => React.ReactNode;
  readonly day: ChannelDay | undefined;
  readonly describe: Describe | undefined;
  /** Names the collections and shows the day does not hold. */
  readonly library?: ChannelLibrary;
  /** Filled with what scrolls the blocks between the identity and the actions. */
  readonly scroll: React.MutableRefObject<((down: boolean) => void) | null>;
}): React.JSX.Element | null {
  const { screen, notes, s, choiceBox } = props;
  const colors = useSetColors();
  // The sheet's edge keeps the shared geometry; a network mark keeps the viewer palette's tint, as Fire's.
  const viewer = useGuideColors();
  const insets = useSafeInsets();
  const channel = screen.lineup.channels.find(
    (c) => c.id.value === screen.about,
  );
  const row = screen.rows[screen.rowIndex.get(screen.about ?? "") ?? -1];
  const read = useSheetRead(channel, props.day, props.describe, props.library);
  const view = useRef<ScrollView>(null);
  // Only these presses scroll it, so where it stands is kept here, held within what there is to show.
  const offset = useRef(0);
  const height = useRef({ view: 0, content: 0 });
  props.scroll.current = (down) => {
    const { content, view: shown } = height.current;
    offset.current = Math.min(
      Math.max(0, content - shown),
      Math.max(0, offset.current + (down ? 1 : -1) * s(96)),
    );
    view.current?.scrollTo({ y: offset.current, animated: true });
  };
  if (channel === undefined || row === undefined) return null;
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
  const small = {
    fontFamily: uiFont("400"),
    fontSize: s(28),
    color: colors.textSecondary,
  };
  const body = {
    fontFamily: uiFont("400"),
    fontSize: s(32),
    color: colors.textPrimary,
  };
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
            backgroundColor: colors.sheetTop,
            width: s(728) + edge,
            paddingRight: edge,
            paddingLeft: s(32),
            paddingTop: insets.top,
            paddingBottom: insets.bottom,
            rowGap: s(20),
          },
          sheetEdgeLine(s, viewer, "Left"),
          { borderLeftColor: colors.seam },
        ]}
      >
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            columnGap: s(24),
          }}
        >
          {/* Fire's `MarkBay`: the mark in the set's logo bay. */}
          <View
            style={{
              backgroundColor: colors.logoBay,
              borderRadius: s(10),
              paddingHorizontal: s(12),
              paddingVertical: s(8),
            }}
          >
            <ChannelMark
              markKey={row.markKey}
              initials={markInitialsOf(row.name)}
              box={{ width: s(MARK_WIDTH), height: s(MARK_HEIGHT) }}
              fontSize={s(MARK_FONT)}
              color={colors.textPrimary}
              tint={viewer.markTint}
            />
          </View>
          <View style={{ flexShrink: 1 }}>
            <Text style={[small, SET_TABULAR]}>
              {row.number === null ? "NOT NUMBERED" : `CHANNEL ${row.number}`}
            </Text>
            <Text
              numberOfLines={1}
              style={{ ...body, fontSize: s(40), fontFamily: uiFont("700") }}
            >
              {row.name}
            </Text>
          </View>
        </View>
        <View style={{ flexDirection: "row", columnGap: s(20) }}>
          {tags.map((tag, at) => (
            <Text
              key={tag}
              style={[
                small,
                // The kids tag is heavier, in the primary text, as Fire's.
                at > 0 && {
                  color: colors.textPrimary,
                  fontFamily: uiFont("800"),
                },
              ]}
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
        <ScrollView
          ref={view}
          style={{ flex: 1 }}
          contentContainerStyle={{ rowGap: s(20) }}
          onLayout={(e) => {
            height.current.view = e.nativeEvent.layout.height;
          }}
          onContentSizeChange={(_, content) => {
            height.current.content = content;
          }}
        >
          {identity === null ? (
            // A channel that cannot be read has no rules to tell (Fire `Rules`, on `row.kind.unreadable`).
            <>
              <Text style={body}>Can&apos;t be read</Text>
              {fromNewerApp(channel) && (
                <Text style={small}>{NEWER_APP_LINE}</Text>
              )}
            </>
          ) : read === null ? (
            <Text accessibilityLiveRegion="polite" style={small}>
              {"Loading\u2026"}
            </Text>
          ) : (
            <>
              <Section title="What it plays" s={s} small={small}>
                {read.properties.description === null && (
                  <Text style={body}>{PLAYS_LEFTOVERS}</Text>
                )}
                {playRows(read.properties).map(([label, value]) => (
                  <Pair key={label} label={label} value={value} s={s} />
                ))}
              </Section>
              {read.held !== null && (
                <Section title="What it holds" s={s} small={small}>
                  <Holds held={read.held} s={s} />
                </Section>
              )}
              {read.properties.timing !== null && (
                <Section title="How it runs" s={s} small={small}>
                  {runRows(read.properties).map(([label, value]) => (
                    <Pair key={label} label={label} value={value} s={s} />
                  ))}
                </Section>
              )}
            </>
          )}
          <Text accessibilityLiveRegion="polite" numberOfLines={3} style={body}>
            {statusLine(row, Number(channel.onSinceMs), row.gettingReady)}
          </Text>
        </ScrollView>
        <View>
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
            <React.Fragment key={choice}>
              {choiceBox(
                !covered && at === screen.choice,
                <Text
                  accessibilityState={{
                    selected: !covered && at === screen.choice,
                  }}
                  style={[body, { fontFamily: uiFont("500") }]}
                >
                  {choiceText(choice)}
                </Text>,
              )}
            </React.Fragment>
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
