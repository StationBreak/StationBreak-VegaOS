// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The name step of a copy (Fire `NameStep`): its name, the number it takes, and Save and watch. Back leaves it unsaved.
// With `onDelete` it is the sheet of a channel of the viewer's own (Fire `EditSheet`'s Name, Save and Delete rows).

import React, { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Text } from "../layout/Text";
import { SetupButton, SetupField } from "../setup/SetupFrame";
import { addBackListener } from "../stan/openingGate";
import type { GuideColors } from "../layout/guideTheme";
import { useSafeInsets } from "../layout/ScreenFitContext";
import { useThemedStyles } from "../layout/useThemedStyles";

export function CopyChannelScreen(props: {
  readonly name: string;
  readonly number: number | null;
  /** Why the last Save did nothing. */
  readonly problem: string | null;
  readonly onSave: (name: string) => void;
  readonly onBack: () => void;
  /** Given for a channel that exists: it is edited, and can be deleted once the viewer says so. */
  readonly onDelete?: () => void;
}): React.JSX.Element {
  const { onBack, onDelete } = props;
  const [asking, setAsking] = useState(false);
  const insets = useSafeInsets();
  const styles = useThemedStyles(stylesFor);
  const [name, setName] = useState(props.name);
  useEffect(() => {
    const sub = addBackListener(() => {
      // Back on the question is its Cancel.
      if (asking) setAsking(false);
      else onBack();
      return true;
    });
    return () => sub.remove();
  }, [onBack, asking]);
  return (
    <View
      style={[
        styles.screen,
        { paddingLeft: insets.left, paddingTop: insets.top },
      ]}
    >
      <View style={styles.column}>
        {asking ? (
          <>
            <Text style={styles.text}>{`Delete ${props.name}?`}</Text>
            <SetupButton
              label="Cancel"
              preferred
              onPress={() => setAsking(false)}
            />
            <SetupButton
              label="Delete"
              onPress={() => {
                setAsking(false);
                onDelete?.();
              }}
            />
          </>
        ) : (
          <>
            <Text style={styles.text}>
              {onDelete === undefined ? "Copy to customise" : "Edit"}
            </Text>
            <SetupField
              label="Name"
              hint="Name"
              value={name}
              onChangeText={setName}
            />
            {props.number === null ? null : (
              <Text style={styles.text}>{`Number  ${props.number}`}</Text>
            )}
          </>
        )}
        {props.problem === null ? null : (
          <Text aria-live="polite" style={styles.text}>
            {props.problem}
          </Text>
        )}
        {asking ? null : (
          <>
            <SetupButton
              label={onDelete === undefined ? "Save and watch" : "Save"}
              preferred
              onPress={() => props.onSave(name)}
            />
            {onDelete === undefined ? null : (
              <SetupButton
                label="Delete channel"
                onPress={() => setAsking(true)}
              />
            )}
          </>
        )}
      </View>
    </View>
  );
}

const stylesFor = (c: GuideColors) =>
  StyleSheet.create({
    // No ground of its own: the live picture shows through its hole (#473).
    screen: { flex: 1 },
    column: { width: "50%", rowGap: 16 },
    text: { color: c.textPrimary, fontSize: 32 },
  });
