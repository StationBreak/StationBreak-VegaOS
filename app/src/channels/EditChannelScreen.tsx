// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The sheet of a channel of the viewer's own (Fire `EditSheet`), also how a new one is made: name, sources, Only
// include, Leave out, play order, episodes and films in a row, Save, Reshuffle and Delete channel. OK turns a value
// row, round past the last. Back asks before it drops changes, and does nothing while a change is stored; Delete asks
// first.

import React, { useEffect, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import {
  canReshuffle,
  DEFAULT_FILM_CAP,
  DEFAULT_SERIES_CAP,
  shownFilmCap,
  shownSeriesCap,
  showsCaps,
  type ChannelDraft,
  type PlayOrder,
} from "@stationbreak/core";
import { Text } from "../layout/Text";
import { SetupButton, SetupField } from "../setup/SetupFrame";
import { addBackListener } from "../stan/openingGate";
import type { GuideColors } from "../layout/guideTheme";
import { useScreenPadding } from "../layout/ScreenFitContext";
import { useThemedStyles } from "../layout/useThemedStyles";
import { SAVING } from "./channelEdit";
import { usePreviewLine, type PreviewOf } from "./channelPreview";
import { ORDER_NAMES } from "./channelSheetText";
import { sourcesText, type ChannelLibrary } from "./channelSources";
import { SourcesScreen } from "./SourcesScreen";
import { NarrowScreen } from "./NarrowScreen";
import { narrowText } from "./narrowChoices";

const NEXT_ORDER: Record<PlayOrder, PlayOrder> = {
  shuffle: "rotation",
  rotation: "inOrder",
  inOrder: "shuffle",
};

// Caps run 1 to 10 and round again (core `shownCap`). A turn gives both a value (Fire `capsTurned`): one without the
// other cannot be saved. From "No limit" it gives both their defaults.
function capsTurned(
  draft: ChannelDraft,
  knob: "seriesCap" | "filmCap",
): Partial<ChannelDraft> {
  const shown = shownSeriesCap(draft);
  const both = {
    seriesCap: draft.seriesCap ?? DEFAULT_SERIES_CAP,
    filmCap: draft.filmCap ?? DEFAULT_FILM_CAP,
  };
  return shown === null
    ? { seriesCap: DEFAULT_SERIES_CAP, filmCap: DEFAULT_FILM_CAP }
    : { ...both, [knob]: (both[knob] % 10) + 1 };
}

// A row is bare when it has nothing to list, as Fire's: the rules may still narrow by what it cannot show.
const summed = (row: string, what: string) =>
  what === "" ? row : `${row}: ${what}`;

type Page = "sources" | "leaveOut" | "narrow";

// What the sheet can change, compared by value (Fire's `draft != opened`).
const editable = (d: ChannelDraft) =>
  JSON.stringify([
    d.name,
    d.order,
    d.seriesCap,
    d.filmCap,
    d.sources,
    d.leaveOut,
    d.filters,
  ]);
const changed = (a: ChannelDraft, b: ChannelDraft) =>
  editable(a) !== editable(b);

const orderName = (draft: ChannelDraft): string => {
  if (draft.order !== null) return ORDER_NAMES[draft.order];
  const kept = draft.kept.find((item) => item.kind === "order");
  return ORDER_NAMES[kept?.kind === "order" ? kept.mode : "shuffle"];
};

export function EditChannelScreen(props: {
  /** The channel as stored. */
  readonly draft: ChannelDraft;
  /** What the pages list; their three rows are left out without it. */
  readonly library?: ChannelLibrary;
  /** What the draft is previewed against; no preview line without it. */
  readonly preview?: PreviewOf;
  /** What happened to the last change: why it was not made, or that it was. */
  readonly message: string | null;
  readonly onSave: (draft: ChannelDraft) => void;
  /** Both absent for a channel not made yet, whose one action is Save and watch. */
  readonly onReshuffle?: () => void;
  readonly onDelete?: () => void;
  readonly onBack: () => void;
}): React.JSX.Element {
  const { onBack } = props;
  const padding = useScreenPadding();
  const styles = useThemedStyles(stylesFor);
  const [draft, setDraft] = useState(props.draft);
  const [asking, setAsking] = useState<"delete" | "leave" | null>(null);
  const [picking, setPicking] = useState<Page | null>(null);
  // The sheet comes back with the focus on the row that opened the page (Fire).
  const [from, setFrom] = useState<Page | null>(null);
  const open = (page: Page) => {
    setFrom(page);
    setPicking(page);
  };
  const dirty = changed(draft, props.draft);
  const saving = props.message === SAVING;
  // What the last change came to says nothing of the draft once it is turned again (Fire clears it).
  const [stale, setStale] = useState<string | null>(null);
  const message = props.message === stale ? null : props.message;
  useEffect(() => {
    const sub = addBackListener(() => {
      // Back on a question is its way out.
      if (saving) return true;
      if (picking !== null) setPicking(null);
      else if (asking !== null) setAsking(null);
      else if (dirty) setAsking("leave");
      else onBack();
      return true;
    });
    return () => sub.remove();
  }, [onBack, picking, asking, dirty, saving]);
  const change = (next: Partial<ChannelDraft>) => {
    if (!saving) setStale(props.message);
    setDraft((was) => ({ ...was, ...next }));
  };
  const series = shownSeriesCap(draft);
  const films = shownFilmCap(draft);
  const { library } = props;
  const previewLine = usePreviewLine(draft, library, props.preview);
  // Only a channel not made yet cannot be deleted. Without its library it has no Sources row to start on.
  const isNew = props.onDelete === undefined && library !== undefined;

  return (
    <View style={[styles.screen, padding]}>
      {picking === "narrow" && library !== undefined ? (
        <NarrowScreen
          library={library}
          filters={draft.filters}
          tier={draft.tier}
          onChange={(filters) => change({ filters })}
          onDone={() => setPicking(null)}
        />
      ) : picking !== null && library !== undefined ? (
        <SourcesScreen
          library={library}
          heading={picking === "leaveOut" ? "Leave out" : "Sources"}
          sources={draft[picking === "leaveOut" ? "leaveOut" : "sources"]}
          onChange={(picked) =>
            change(
              picking === "leaveOut"
                ? { leaveOut: picked }
                : { sources: picked },
            )
          }
          onDone={() => setPicking(null)}
        />
      ) : (
        // A question is its own page, from the top: the sheet's scroll would leave it above the screen.
        <ScrollView
          key={asking === null ? "sheet" : "question"}
          style={styles.scroll}
          contentContainerStyle={styles.column}
        >
          {asking !== null ? (
            <>
              <Text style={styles.text}>
                {asking === "delete"
                  ? `Delete ${props.draft.name}?`
                  : "Leave without saving?"}
              </Text>
              <SetupButton
                label={asking === "delete" ? "Cancel" : "Keep editing"}
                preferred
                onPress={() => setAsking(null)}
              />
              <SetupButton
                label={asking === "delete" ? "Delete" : "Leave"}
                onPress={() => {
                  setAsking(null);
                  if (asking === "delete") props.onDelete?.();
                  else onBack();
                }}
              />
            </>
          ) : (
            <>
              <Text style={styles.text}>
                {props.onDelete === undefined ? "New channel" : "Edit"}
              </Text>
              <SetupField
                label="Name"
                hint="Name"
                value={draft.name}
                onChangeText={(name) => change({ name })}
              />
              {library === undefined ? null : (
                <>
                  <SetupButton
                    label={`Sources: ${sourcesText(draft.sources) || "Nothing"}`}
                    // A new channel starts on the row it cannot be saved without (Fire starts on its sources step).
                    preferred={from === "sources" || (from === null && isNew)}
                    logAs="sources"
                    onPress={() => open("sources")}
                  />
                  <SetupButton
                    label={summed("Only include", narrowText(draft.filters))}
                    preferred={from === "narrow"}
                    logAs="only-include"
                    onPress={() => open("narrow")}
                  />
                  <SetupButton
                    label={summed("Leave out", sourcesText(draft.leaveOut))}
                    preferred={from === "leaveOut"}
                    logAs="leave-out"
                    onPress={() => open("leaveOut")}
                  />
                </>
              )}
              <SetupButton
                label={`Play order: ${orderName(draft)}`}
                preferred={from === null && !isNew}
                onPress={() =>
                  // A kept order turns from Shuffle, as Fire's.
                  change({ order: NEXT_ORDER[draft.order ?? "shuffle"] })
                }
              />
              {showsCaps(draft) ? (
                <>
                  <SetupButton
                    label={`Episodes in a row: ${series ?? "No limit"}`}
                    onPress={() => change(capsTurned(draft, "seriesCap"))}
                  />
                  <SetupButton
                    label={`Films of a collection in a row: ${films ?? "No limit"}`}
                    onPress={() => change(capsTurned(draft, "filmCap"))}
                  />
                </>
              ) : null}
              {previewLine === null ? null : (
                <Text aria-live="polite" style={styles.preview}>
                  {previewLine}
                </Text>
              )}
              {message === null ? null : (
                <Text aria-live="polite" style={styles.text}>
                  {message}
                </Text>
              )}
              <SetupButton
                label={props.onDelete === undefined ? "Save and watch" : "Save"}
                onPress={() => {
                  setStale(null);
                  props.onSave(draft);
                }}
              />
              {/* A new seed for what is stored: not over changes that are not (Fire). */}
              {!dirty &&
              canReshuffle(draft) &&
              props.onReshuffle !== undefined ? (
                <SetupButton label="Reshuffle" onPress={props.onReshuffle} />
              ) : null}
              {props.onDelete === undefined ? null : (
                <SetupButton
                  label="Delete channel"
                  onPress={() => setAsking("delete")}
                />
              )}
            </>
          )}
        </ScrollView>
      )}
    </View>
  );
}

const stylesFor = (c: GuideColors) =>
  StyleSheet.create({
    // No ground of its own: the live picture shows through its hole (#473).
    screen: { flex: 1 },
    scroll: { width: "50%" },
    column: { rowGap: 16 },
    text: { color: c.textPrimary, fontSize: 32 },
    preview: { color: c.textSecondary, fontSize: 28 },
  });
