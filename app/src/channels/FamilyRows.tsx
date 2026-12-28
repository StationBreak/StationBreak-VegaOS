// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The builder's Family channel and Cap rows (Fire `PlayRowKind.Family` and `Cap`). On starts at Tots, off asks first,
// and the cap goes round Tots, Kids and Teens. The tier is the channel's number band, so a turn takes that band's first
// free number, and is not made when it has none.

import React, { useState } from "react";
import { StyleSheet } from "react-native";
import {
  withTier,
  type ChannelDraft,
  type FamilyTier,
} from "@stationbreak/core";
import { Text } from "../layout/Text";
import { SetupButton } from "../setup/SetupFrame";
import type { GuideColors } from "../layout/guideTheme";
import { useScaledStyles } from "../layout/useScaledStyles";
import type { Question } from "./BuilderQuestion";
import { bandFullLine, TIER_NAMES } from "./familyText";
import { TurnRow } from "./TurnRow";

const TIERS: readonly FamilyTier[] = ["tots", "kids", "teens"];

/** The numbers a channel of a tier's band may take, lowest first. */
export type NumbersOf = (tier: FamilyTier | null) => readonly number[];

export function FamilyRows(props: {
  readonly draft: ChannelDraft;
  readonly numbers: NumbersOf;
  readonly onChange: (next: Partial<ChannelDraft>) => void;
  /** Puts the question before turning it off; the screen holds and draws it. */
  readonly onAsk: (question: Question) => void;
}): React.JSX.Element {
  const { draft, onAsk } = props;
  const styles = useScaledStyles(stylesFor);
  // Said only of the draft that was turned: any later change takes it down.
  const [full, setFull] = useState<{
    readonly draft: ChannelDraft;
    readonly line: string;
  } | null>(null);
  const turn = (tier: FamilyTier | null) => {
    const [free] = props.numbers(tier);
    if (free === undefined) {
      setFull({ draft, line: bandFullLine(tier) });
      return;
    }
    props.onChange(withTier(draft, tier, free));
  };
  return (
    <>
      <SetupButton
        label={`Family channel: ${draft.tier === null ? "Off" : "On"}`}
        onPress={() =>
          draft.tier === null
            ? turn("tots")
            : onAsk({
                text: "This channel will no longer be held to kids content",
                action: "Turn off",
                keep: "Keep it on",
                onAction: () => turn(null),
              })
        }
      />
      {draft.tier === null ? (
        // There to see, dimmed and no stop of the focus (Fire `CapOff`).
        <Text style={styles.off}>
          Cap: {Object.values(TIER_NAMES).join(" · ")}
        </Text>
      ) : (
        <TurnRow
          label={`Cap: ${TIER_NAMES[draft.tier]}`}
          onPress={() =>
            turn(TIERS[(TIERS.indexOf(draft.tier!) + 1) % TIERS.length])
          }
          onTurn={(by) => {
            const next = TIERS[TIERS.indexOf(draft.tier!) + by];
            if (next !== undefined) turn(next);
          }}
        />
      )}
      {full?.draft !== draft ? null : (
        <Text aria-live="polite" style={styles.text}>
          {full.line}
        </Text>
      )}
    </>
  );
}

const stylesFor = (c: GuideColors, dp: (n: number) => number) =>
  StyleSheet.create({
    text: { color: c.textPrimary, fontSize: dp(16) },
    off: { color: c.textSecondary, fontSize: dp(16), opacity: 0.5 },
  });
