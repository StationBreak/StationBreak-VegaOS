// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The sheet of a channel of the viewer's own (Fire `EditSheet`): name, sources, Only include, play order, episodes and
// films in a row, Save, Reshuffle and Delete channel. OK turns a value row, round past the last. Back asks before it
// drops changes, and does nothing while a change is stored; Delete asks first.

import React, { useCallback, useEffect, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { canReshuffle, type ChannelDraft } from "@stationbreak/core";
import { Text } from "../layout/Text";
import { BuilderHead } from "./BuilderHead";
import { problemShown } from "./familyText";
import { SetupButton, SetupField } from "../setup/SetupFrame";
import { addBackListener } from "../stan/openingGate";
import type { GuideColors } from "../layout/guideTheme";
import { useScreenPadding } from "../layout/ScreenFitContext";
import { useScaledStyles } from "../layout/useScaledStyles";
import { changed, SAVING } from "./channelEdit";
import { usePreviewLine, type PreviewOf } from "./channelPreview";
import { sourcesText, type ChannelLibrary } from "./channelSources";
import { SourcesScreen } from "./SourcesScreen";
import type { NumbersOf } from "./FamilyRows";
import { KeptRows } from "./KeptRows";
import { NarrowScreen } from "./NarrowScreen";
import { NumberRow } from "./NumberRow";
import { PlayRows } from "./PlayRows";

type Page = "sources" | "narrow";

export function EditChannelScreen(props: {
  /** The channel as stored. */
  readonly draft: ChannelDraft;
  /** What the pages list; their three rows are left out without it. */
  readonly library?: ChannelLibrary;
  /** What the draft is previewed against; no preview line without it. */
  readonly preview?: PreviewOf;
  /** The numbers the channel may take in each tier, its own among them. */
  readonly numbers: NumbersOf;
  /** What happened to the last change: why it was not made, or that it was. */
  readonly message: string | null;
  readonly onSave: (draft: ChannelDraft) => void;
  readonly onReshuffle: () => void;
  readonly onDelete: () => void;
  readonly onBack: () => void;
}): React.JSX.Element {
  const { onBack } = props;
  const padding = useScreenPadding();
  const styles = useScaledStyles(stylesFor);
  const [draft, setDraft] = useState(props.draft);
  const [asking, setAsking] = useState<"delete" | "leave" | null>(null);
  const [picking, setPicking] = useState<Page | null>(null);
  const [askingOff, setAskingOff] = useState(false);
  // The sheet comes back with the focus on the row that opened the page or the question (Fire).
  const [from, setFrom] = useState<Page | "delete" | null>(null);
  const open = (page: Page) => {
    setFrom(page);
    setPicking(page);
  };
  const dirty = changed(draft, props.draft);
  const saving = props.message === SAVING;
  // What the last change came to says nothing of the draft once it is turned again (Fire clears it).
  const [stale, setStale] = useState<string | null>(null);
  const message = props.message === stale ? null : props.message;
  // Out of a question with nothing done.
  const stay = useCallback(() => {
    if (asking === "delete") setFrom("delete");
    setAsking(null);
  }, [asking]);
  useEffect(() => {
    const sub = addBackListener(() => {
      // Back on a question is its way out.
      if (saving) return true;
      if (picking !== null) setPicking(null);
      else if (askingOff) setAskingOff(false);
      else if (asking !== null) stay();
      else if (dirty) setAsking("leave");
      else onBack();
      return true;
    });
    return () => sub.remove();
  }, [onBack, picking, askingOff, asking, stay, dirty, saving]);
  const change = (next: Partial<ChannelDraft>) => {
    if (!saving) setStale(props.message);
    setDraft((was) => ({ ...was, ...next }));
  };
  const { library } = props;
  const previewLine = usePreviewLine(draft, library, props.preview);
  // The sheet says whatever is wrong (Fire `problemShown`).
  const found = problemShown(draft, null);
  const problem = found === message ? null : found;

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
          sources={draft.sources}
          leaveOut={draft.leaveOut}
          onChange={change}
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
                onPress={stay}
              />
              <SetupButton
                label={asking === "delete" ? "Delete" : "Leave"}
                onPress={() => {
                  setAsking(null);
                  if (asking === "delete") props.onDelete();
                  else onBack();
                }}
              />
            </>
          ) : (
            <>
              <BuilderHead title={draft.name.trim() || props.draft.name}>
                <Text style={styles.label}>Edit</Text>
              </BuilderHead>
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
                    preferred={from === "sources"}
                    logAs="sources"
                    onPress={() => open("sources")}
                  />
                  <SetupButton
                    label="Only include"
                    preferred={from === "narrow"}
                    logAs="only-include"
                    onPress={() => open("narrow")}
                  />
                </>
              )}
              <PlayRows
                draft={draft}
                onChange={change}
                preferred={from === null}
                numbers={props.numbers}
                asking={askingOff}
                onAsk={setAskingOff}
              />
              <NumberRow
                draft={draft}
                numbers={props.numbers(draft.tier)}
                onChange={change}
              />
              <KeptRows draft={draft} onChange={change} />
              {previewLine === null ? null : (
                <Text aria-live="polite" style={styles.preview}>
                  {previewLine}
                </Text>
              )}
              {problem === null ? null : (
                <Text aria-live="polite" style={styles.text}>
                  {problem}
                </Text>
              )}
              {message === null ? null : (
                <Text aria-live="polite" style={styles.text}>
                  {message}
                </Text>
              )}
              <SetupButton
                label="Save"
                onPress={() => {
                  setStale(null);
                  props.onSave(draft);
                }}
              />
              {/* A new seed for what is stored: not over changes that are not (Fire). */}
              {!dirty && canReshuffle(draft) ? (
                <SetupButton label="Reshuffle" onPress={props.onReshuffle} />
              ) : null}
              <SetupButton
                label="Delete channel"
                preferred={from === "delete"}
                onPress={() => setAsking("delete")}
              />
            </>
          )}
        </ScrollView>
      )}
    </View>
  );
}

const stylesFor = (c: GuideColors, dp: (n: number) => number) =>
  StyleSheet.create({
    // No ground of its own: the live picture shows through its hole (#473).
    screen: { flex: 1 },
    scroll: { width: "50%" },
    column: { rowGap: dp(8) },
    text: { color: c.textPrimary, fontSize: dp(16) },
    preview: { color: c.textSecondary, fontSize: dp(14) },
    label: { color: c.textSecondary, fontSize: dp(14) },
  });
