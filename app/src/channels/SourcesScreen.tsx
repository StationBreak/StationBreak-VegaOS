// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The builder's Sources page (Fire `SourceTabs` and `SourceList`): a tab of the server's libraries, its collections,
// tags, genres or a title search, each row ticked while it is chosen, and at the foot of the page its one way on (Fire `Footer`). "Only
// include", at the head of the list, opens its rows in place (Fire `linesOf`); their "Leave out" turns the ticks from
// what the channel draws from to what it leaves out. Done and Back return with what is set.

import React, { useMemo, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import type { DraftFilters, DraftSource, FamilyTier } from "@stationbreak/core";
import { Text } from "../layout/Text";
import { SetupButton, SetupField } from "../setup/SetupFrame";
import type { GuideColors } from "../layout/guideTheme";
import { useScaledStyles } from "../layout/useScaledStyles";
import {
  SOURCE_TABS,
  sourceRows,
  unlistedRows,
  type ChannelLibrary,
  type SourceTab,
} from "./channelSources";
import { NarrowRows } from "./NarrowRows";
import { TickList } from "./TickList";

const tabOf = (kind: DraftSource["kind"]): SourceTab =>
  kind === "show" || kind === "pick" ? "title" : kind;

// What a tab with no rows says; null while there is nothing to say yet.
function emptyLine(tab: SourceTab, library: ChannelLibrary): string | null {
  if (tab === "title") return null;
  if (tab === "library" && library.libraryNames === undefined) return null;
  if (tab === "library" && library.libraryNames === null)
    return "Library names can't be read right now";
  // Not read, so not known to be none (Fire `builder_list_unavailable`).
  return tab === "collection" && !library.snapshot.collectionsSynced
    ? "This list can't be read right now"
    : "Nothing here yet";
}

export function SourcesScreen(props: {
  readonly library: ChannelLibrary;
  readonly sources: readonly DraftSource[];
  readonly leaveOut: readonly DraftSource[];
  readonly filters: DraftFilters;
  readonly tier: FamilyTier | null;
  readonly onChange: (
    picked:
      | { readonly filters: DraftFilters }
      | { readonly sources: readonly DraftSource[] }
      | { readonly leaveOut: readonly DraftSource[] },
  ) => void;
  readonly onDone: () => void;
  /** "Done" unless the page is a step with one after it. */
  readonly doneLabel?: string;
  /** Why the page cannot be left yet: its button is dimmed, with this under it. */
  readonly blocked?: string;
  /** What stands between the lists and the button. */
  readonly children?: React.ReactNode;
  /** Whether Only include's rows are open; the screen holds it, for Back. */
  readonly narrowOpen: boolean;
  readonly onNarrowOpen: (open: boolean) => void;
}): React.JSX.Element {
  const styles = useScaledStyles(stylesFor);
  const [tab, setTab] = useState<SourceTab>("library");
  const [search, setSearch] = useState("");
  const [leaving, setLeaving] = useState(false);
  const { library, narrowOpen } = props;
  // The page opened from the sheet's Only include starts on it, and closing the rows returns to it.
  const [arrivedOpen] = useState(narrowOpen);
  const [opened, setOpened] = useState(narrowOpen);
  if (narrowOpen && !opened) setOpened(true);
  const ticked = leaving ? props.leaveOut : props.sources;
  // What the channel held on arrival and its tab does not list is listed first, so it can be unticked; the shows and
  // films it holds are listed above the title search's results.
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
        {/* Short buttons, so that all of them fit under a step's heading; it still scrolls if a long heading leaves less. */}
        <ScrollView style={styles.tabs} contentContainerStyle={styles.tabList}>
          {SOURCE_TABS.map(([key, label]) => (
            <SetupButton
              key={key}
              label={label}
              compact
              emphasis={key === tab}
              selected={key === tab}
              preferred={!arrivedOpen && key === "library"}
              onPress={() => setTab(key)}
            />
          ))}
        </ScrollView>
        <View style={styles.entries}>
          <TickList
            // The rows of Only include, then the search, head the list and scroll with it, whichever tab is open.
            header={
              <View style={styles.head}>
                <SetupButton
                  label="Only include"
                  preferred={opened && (arrivedOpen || !narrowOpen)}
                  onPress={() => props.onNarrowOpen(!narrowOpen)}
                />
                {narrowOpen ? (
                  <NarrowRows
                    library={library}
                    filters={props.filters}
                    tier={props.tier}
                    onChange={(filters) => props.onChange({ filters })}
                    leaving={leaving}
                    onLeaving={() => setLeaving((was) => !was)}
                  />
                ) : null}
                {tab === "title" ? (
                  <SetupField
                    label="Search"
                    hint="Type part of a name (2 to 64 characters)"
                    value={search}
                    onChangeText={setSearch}
                  />
                ) : null}
              </View>
            }
            rows={rows}
            ticked={ticked}
            onChange={(picked) =>
              props.onChange(
                leaving ? { leaveOut: picked } : { sources: picked },
              )
            }
            empty={emptyLine(tab, library)}
          />
        </View>
      </View>
      {props.children}
      <SetupButton
        label={props.doneLabel ?? "Done"}
        hint={props.blocked}
        disabled={props.blocked !== undefined}
        onPress={props.onDone}
      />
      {props.blocked === undefined ? null : (
        <Text style={styles.why}>{props.blocked}</Text>
      )}
    </View>
  );
}

const stylesFor = (c: GuideColors, dp: (n: number) => number) =>
  StyleSheet.create({
    // Left of the picture's hole, as the sheet is (Fire `BuilderSteps`).
    page: { flex: 1, width: "50%", rowGap: dp(8) },
    columns: { flex: 1, flexDirection: "row", columnGap: dp(16) },
    // Wider than Fire's 168 dp: a button's pill padding left "Collections" breaking mid-word.
    tabs: { width: dp(192), flexGrow: 0 },
    tabList: { rowGap: dp(4) },
    entries: { flex: 1 },
    head: { rowGap: dp(8), paddingBottom: dp(8) },
    text: { color: c.textPrimary, fontSize: dp(16) },
    why: { color: c.textSecondary, fontSize: dp(14) },
  });
