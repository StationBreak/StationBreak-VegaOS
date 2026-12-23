// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The sheet of a channel of the viewer's own (Fire `EditSheet`): name, play order, episodes and films in a row, Save,
// Reshuffle and Delete channel. OK turns a value row. Back asks before it drops changes; Delete asks first.

import React, { useEffect, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import {
  canReshuffle,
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
import { useSafeInsets } from "../layout/ScreenFitContext";
import { useThemedStyles } from "../layout/useThemedStyles";
import { ORDER_NAMES } from "./channelSheetText";

const NEXT_ORDER: Record<PlayOrder, PlayOrder> = {
  shuffle: "rotation",
  rotation: "inOrder",
  inOrder: "shuffle",
};

// Caps run 1 to 10 and round again (core `shownCap`).
const nextCap = (shown: number | null) => ((shown ?? 0) % 10) + 1;

const orderName = (draft: ChannelDraft): string => {
  if (draft.order !== null) return ORDER_NAMES[draft.order];
  const kept = draft.kept.find((item) => item.kind === "order");
  return ORDER_NAMES[kept?.kind === "order" ? kept.mode : "shuffle"];
};

export function EditChannelScreen(props: {
  /** The channel as stored. */
  readonly draft: ChannelDraft;
  /** What happened to the last change: why it was not made, or that it was. */
  readonly message: string | null;
  readonly onSave: (draft: ChannelDraft) => void;
  readonly onReshuffle: () => void;
  readonly onDelete: () => void;
  readonly onBack: () => void;
}): React.JSX.Element {
  const { onBack } = props;
  const insets = useSafeInsets();
  const styles = useThemedStyles(stylesFor);
  const [draft, setDraft] = useState(props.draft);
  const [asking, setAsking] = useState<"delete" | "leave" | null>(null);
  const dirty = draft !== props.draft;
  useEffect(() => {
    const sub = addBackListener(() => {
      // Back on a question is its way out.
      if (asking !== null) setAsking(null);
      else if (dirty) setAsking("leave");
      else onBack();
      return true;
    });
    return () => sub.remove();
  }, [onBack, asking, dirty]);
  const change = (next: Partial<ChannelDraft>) =>
    setDraft((was) => ({ ...was, ...next }));
  const series = shownSeriesCap(draft);
  const films = shownFilmCap(draft);

  return (
    <View
      style={[
        styles.screen,
        { paddingLeft: insets.left, paddingTop: insets.top },
      ]}
    >
      <ScrollView style={styles.scroll} contentContainerStyle={styles.column}>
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
                if (asking === "delete") props.onDelete();
                else onBack();
              }}
            />
          </>
        ) : (
          <>
            <Text style={styles.text}>Edit</Text>
            <SetupField
              label="Name"
              hint="Name"
              value={draft.name}
              onChangeText={(name) => change({ name })}
            />
            <SetupButton
              label={`Play order: ${orderName(draft)}`}
              preferred
              onPress={() =>
                change({
                  order:
                    draft.order === null ? "shuffle" : NEXT_ORDER[draft.order],
                })
              }
            />
            {showsCaps(draft) ? (
              <>
                <SetupButton
                  label={`Episodes in a row: ${series ?? "No limit"}`}
                  onPress={() => change({ seriesCap: nextCap(series) })}
                />
                <SetupButton
                  label={`Films of a collection in a row: ${films ?? "No limit"}`}
                  onPress={() => change({ filmCap: nextCap(films) })}
                />
              </>
            ) : null}
            {props.message === null ? null : (
              <Text aria-live="polite" style={styles.text}>
                {props.message}
              </Text>
            )}
            <SetupButton label="Save" onPress={() => props.onSave(draft)} />
            {/* A new seed for what is stored: not over changes that are not (Fire). */}
            {!dirty && canReshuffle(draft) ? (
              <SetupButton label="Reshuffle" onPress={props.onReshuffle} />
            ) : null}
            <SetupButton
              label="Delete channel"
              onPress={() => setAsking("delete")}
            />
          </>
        )}
      </ScrollView>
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
  });
