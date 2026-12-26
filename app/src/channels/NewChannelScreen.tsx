// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// Making a new channel, or a copy of a built-in one, in Fire's three steps (`BuilderSteps`): sources (with Only include
// and Leave out), how it plays, and its name, ending in Save and watch. Each step carries the preview of what it would
// air. Back goes a step back, and from the first asks before it drops the choices; while the channel is stored it does
// nothing.

import React, { useEffect, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { hasPool, type ChannelDraft } from "@stationbreak/core";
import { Text } from "../layout/Text";
import { BuilderHead } from "./BuilderHead";
import { problemShown } from "./familyText";
import { SetupButton, SetupField } from "../setup/SetupFrame";
import { addBackListener } from "../stan/openingGate";
import type { GuideColors } from "../layout/guideTheme";
import { useScreenPadding } from "../layout/ScreenFitContext";
import { useScaledStyles } from "../layout/useScaledStyles";
import { copySummary } from "./channelCopy";
import { changed, SAVING, suggestedName } from "./channelEdit";
import { usePreviewLine, type PreviewOf } from "./channelPreview";
import type { ChannelLibrary } from "./channelSources";
import type { NumbersOf } from "./FamilyRows";
import { KeptRows } from "./KeptRows";
import { NarrowScreen } from "./NarrowScreen";
import { NumberRow } from "./NumberRow";
import { PlayRows } from "./PlayRows";
import { SourcesScreen } from "./SourcesScreen";

const STEPS = [
  ["sources", "Sources"],
  ["play", "How it plays"],
  ["name", "Name"],
] as const;
type Step = (typeof STEPS)[number][0];

export function NewChannelScreen(props: {
  readonly draft: ChannelDraft;
  /** A copy is headed by its name, not "New channel". */
  readonly copy?: boolean;
  /** The built-in channel a copy was made from. */
  readonly keptFrom?: string | null;
  readonly library: ChannelLibrary;
  /** What the draft is previewed against. */
  readonly preview: PreviewOf;
  /** The numbers the channel may take in each tier, its own among them. */
  readonly numbers: NumbersOf;
  /** Why the channel was not made, or that it is being stored. */
  readonly message: string | null;
  readonly onSave: (draft: ChannelDraft) => void;
  readonly onBack: () => void;
}): React.JSX.Element {
  const { library, onBack } = props;
  const padding = useScreenPadding();
  const styles = useScaledStyles(stylesFor);
  const [draft, setDraft] = useState(props.draft);
  const [step, setStep] = useState<Step>("sources");
  const [narrowing, setNarrowing] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [asking, setAsking] = useState(false);
  // What the last save came to says nothing of the draft once it is changed (Fire clears it).
  const [stale, setStale] = useState<string | null>(null);
  const message = props.message === stale ? null : props.message;
  const saving = props.message === SAVING;
  const previewLine = usePreviewLine(draft, library, props.preview, true);
  const chosen = hasPool(draft);
  // What is wrong on this step (Fire `problemShown`); with no source yet, the line that says why Next waits is enough.
  const found = chosen ? problemShown(draft, step) : null;
  const problem = found === message ? null : found;
  const dirty = changed(draft, props.draft);
  useEffect(() => {
    const sub = addBackListener(() => {
      if (saving) return true;
      if (narrowing) setNarrowing(false);
      else if (asking) setAsking(false);
      else if (leaving) setLeaving(false);
      else if (step === "name") setStep("play");
      else if (step === "play") setStep("sources");
      else if (dirty) setLeaving(true);
      else onBack();
      return true;
    });
    return () => sub.remove();
  }, [onBack, saving, narrowing, asking, leaving, step, dirty]);
  const change = (next: Partial<ChannelDraft>) => {
    if (!saving) setStale(props.message);
    setDraft((was) => ({ ...was, ...next }));
  };

  const head = (
    <BuilderHead
      title={
        props.copy ? draft.name.trim() || props.draft.name : "New channel"
      }
    >
      <View style={styles.strip}>
        {STEPS.map(([key, name]) => (
          <Text key={key} style={key === step ? styles.current : styles.other}>
            {name}
          </Text>
        ))}
      </View>
    </BuilderHead>
  );
  const preview =
    previewLine === null ? null : (
      <Text
        aria-live="polite"
        style={step === "sources" ? styles.preview : styles.other}
      >
        {previewLine}
      </Text>
    );
  const previewed = (
    <>
      {preview}
      {problem === null ? null : (
        <Text aria-live="polite" style={styles.other}>
          {problem}
        </Text>
      )}
    </>
  );

  let body: React.JSX.Element;
  if (leaving) {
    body = (
      <View style={styles.column}>
        <Text style={styles.text}>Leave without saving?</Text>
        <SetupButton
          label="Keep building"
          preferred
          onPress={() => setLeaving(false)}
        />
        <SetupButton label="Leave" onPress={onBack} />
      </View>
    );
  } else if (narrowing) {
    body = (
      <NarrowScreen
        library={library}
        filters={draft.filters}
        tier={draft.tier}
        onChange={(filters) => change({ filters })}
        onDone={() => setNarrowing(false)}
      />
    );
  } else if (step === "sources") {
    body = (
      <>
        {head}
        <SourcesScreen
          library={library}
          sources={draft.sources}
          leaveOut={draft.leaveOut}
          onChange={change}
          onNarrow={() => setNarrowing(true)}
          doneLabel="Next"
          onDone={() => {
            if (chosen) setStep("play");
          }}
        />
        {chosen ? (
          previewed
        ) : (
          <Text style={styles.preview}>
            Choose at least one source to continue.
          </Text>
        )}
      </>
    );
  } else {
    body = (
      <ScrollView
        key={step}
        style={styles.half}
        contentContainerStyle={styles.column}
      >
        {head}
        {step === "play" ? (
          <>
            <PlayRows
              draft={draft}
              onChange={change}
              preferred
              numbers={props.numbers}
              asking={asking}
              onAsk={setAsking}
            />
            <KeptRows draft={draft} from={props.keptFrom} onChange={change} />
            {previewed}
            <SetupButton
              label="Next"
              onPress={() => {
                // The name it would be given is there to see and change (Fire `suggested`).
                if (draft.name.trim() === "")
                  change({ name: suggestedName(draft) });
                setStep("name");
              }}
            />
          </>
        ) : (
          <>
            <SetupField
              label="Name"
              hint="Name"
              value={draft.name}
              onChangeText={(name) => change({ name })}
            />
            <NumberRow
              draft={draft}
              numbers={props.numbers(draft.tier)}
              onChange={change}
            />
            {previewed}
            {message === null ? null : (
              <Text aria-live="polite" style={styles.text}>
                {message}
              </Text>
            )}
            <SetupButton
              label="Save and watch"
              preferred
              onPress={() => {
                setStale(null);
                props.onSave(draft);
              }}
            />
            <Text numberOfLines={2} style={styles.other}>
              {copySummary(draft, library)}
            </Text>
          </>
        )}
      </ScrollView>
    );
  }
  return <View style={[styles.screen, padding]}>{body}</View>;
}

const stylesFor = (c: GuideColors, dp: (n: number) => number) =>
  StyleSheet.create({
    // No ground of its own: the live picture shows through its hole (#473).
    screen: { flex: 1, rowGap: dp(8) },
    // Left of the picture's hole, as the sheet is.
    half: { width: "50%" },
    column: { width: "100%", rowGap: dp(8) },
    strip: { flexDirection: "row", columnGap: dp(16) },
    text: { color: c.textPrimary, fontSize: dp(16) },
    current: { color: c.textPrimary, fontSize: dp(14), fontWeight: "700" },
    other: { color: c.textSecondary, fontSize: dp(14) },
    // Left of the picture, also where it stands under a page of its own.
    preview: { color: c.textSecondary, fontSize: dp(14), width: "50%" },
  });
