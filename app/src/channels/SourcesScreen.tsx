// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The builder's Sources page (Fire `SourceTabs` and `SourceList`): a tab of the library's collections, tags, genres or
// a title search, each row ticked while it is chosen. "Leave out" turns the ticks from what the channel draws from to
// what it leaves out (Fire `NarrowRowKind.LeaveOut`). Done and Back return with what is ticked.

import React, { useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import type { DraftSource } from "@stationbreak/core";
import { Text } from "../layout/Text";
import { SetupButton, SetupField } from "../setup/SetupFrame";
import type { GuideColors } from "../layout/guideTheme";
import { useThemedStyles } from "../layout/useThemedStyles";
import {
  SOURCE_TABS,
  sourceRows,
  unlistedRows,
  type ChannelLibrary,
  type SourceTab,
} from "./channelSources";
import { TickList } from "./TickList";

const tabOf = (kind: DraftSource["kind"]): SourceTab =>
  kind === "library"
    ? "collection"
    : kind === "show" || kind === "pick"
      ? "title"
      : kind;

export function SourcesScreen(props: {
  readonly library: ChannelLibrary;
  readonly sources: readonly DraftSource[];
  readonly leaveOut: readonly DraftSource[];
  readonly onChange: (
    picked:
      | { readonly sources: readonly DraftSource[] }
      | { readonly leaveOut: readonly DraftSource[] },
  ) => void;
  readonly onDone: () => void;
  /** "Done" unless the page is a step with one after it. */
  readonly doneLabel?: string;
  /** Opens Only include from this page, where it is a step of a new channel. */
  readonly onNarrow?: () => void;
}): React.JSX.Element {
  const styles = useThemedStyles(stylesFor);
  const [tab, setTab] = useState<SourceTab>("collection");
  const [search, setSearch] = useState("");
  const [leaving, setLeaving] = useState(false);
  const { library } = props;
  const ticked = leaving ? props.leaveOut : props.sources;
  // What the channel held on arrival and its tab does not list is listed first, so it can be unticked. A source from
  // a whole library has no tab of its own (it goes with the collections); the shows and films it holds are listed above the title search's results.
  const [arrived] = useState(() => ({
    sources: props.sources,
    leaveOut: props.leaveOut,
  }));
  const held = leaving ? arrived.leaveOut : arrived.sources;
  const rows = useMemo(() => {
    const listed = sourceRows(library, tab, search);
    const here = held.filter((s) => tabOf(s.kind) === tab);
    return [...unlistedRows(here, listed), ...listed];
  }, [library, tab, search, held]);

  return (
    <View style={styles.page}>
      <Text style={styles.text}>{leaving ? "Leave out" : "Sources"}</Text>
      <View style={styles.columns}>
        {/* The tabs, one under another, beside the list (Fire `SourceTabs`). */}
        <View style={styles.tabs}>
          {SOURCE_TABS.map(([key, label]) => (
            <SetupButton
              key={key}
              label={label}
              emphasis={key === tab}
              preferred={key === "collection"}
              onPress={() => setTab(key)}
            />
          ))}
          <SetupButton
            label={`Leave out: ${leaving ? "On" : "Off"}`}
            onPress={() => setLeaving((was) => !was)}
          />
          {props.onNarrow === undefined ? null : (
            <SetupButton label="Only include" onPress={props.onNarrow} />
          )}
          <SetupButton
            label={props.doneLabel ?? "Done"}
            onPress={props.onDone}
          />
        </View>
        <View style={styles.entries}>
          {tab === "title" ? (
            <SetupField
              label="Search"
              hint="Type part of a name (2 to 64 characters)"
              value={search}
              onChangeText={setSearch}
            />
          ) : null}
          <TickList
            rows={rows}
            ticked={ticked}
            onChange={(picked) =>
              props.onChange(
                leaving ? { leaveOut: picked } : { sources: picked },
              )
            }
            sayEmpty={tab !== "title"}
          />
        </View>
      </View>
    </View>
  );
}

const stylesFor = (c: GuideColors) =>
  StyleSheet.create({
    // Left of the picture's hole, as the sheet is (Fire `BuilderSteps`).
    page: { flex: 1, width: "50%", rowGap: 16 },
    columns: { flex: 1, flexDirection: "row", columnGap: 32 },
    // Fire's 168 dp.
    tabs: { width: 336, rowGap: 8 },
    entries: { flex: 1, rowGap: 16 },
    text: { color: c.textPrimary, fontSize: 32 },
  });
