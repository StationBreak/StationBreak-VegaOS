// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { useTVEventHandler } from "@amazon-devices/react-native-kepler";
import { addBackListener, unlessOpening } from "../stan/openingGate";
import React, { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import type { LoadProgress } from "../data";
import type { GuideColors } from "../layout/guideTheme";
import { Text } from "../layout/Text";
import { useScaledStyles } from "../layout/useScaledStyles";
import { useSetupType } from "../layout/useSetupType";
import {
  BodyText,
  ProblemLine,
  SetupButton,
  SetupScaffold,
} from "../setup/SetupFrame";
import { firstSyncCue } from "../stan/stanCues";
import { STILL_SECONDS } from "../stan/stanMotion";
import { useReducedMotion } from "../stan/useLoop";
import {
  CHEER_MS,
  WAITING_FOR_NETWORK_MS,
  countLine,
  fractionOf,
  phaseOf,
  progressDescription,
  type FirstSyncPhase,
} from "./firstSyncPhase";

// The first-sync screen (the Fire app's `FirstSyncScreen`): "Getting your library ready" with a count and a bar while the library is read,
// "Building your channels…" while the lineup is built, then "Your library is ready" with Stan cheering, then live TV. Stan works the aerial
// the whole time. While it works nothing takes focus or keys, and Back stays. During the cheer any key skips it (Back too: on to live TV, never out of the
// app), and it ends by itself after `CHEER_MS`. The count and the bar change as the load reports; they do not animate.

export interface FirstSyncScreenProps {
  /** The load's progress; null before it reports. Ignored once `cheering`. */
  readonly progress: LoadProgress | null;
  /** The lineup is built: show the cheer, and call `onCheered` after it (or at once, on a key). */
  readonly cheering?: boolean;
  /** The cheer held over live TV (`CheerCover`): the same screen with no timer, key, Back or focus of its own. */
  readonly still?: boolean;
  /** Called once, when the cheer ends. `at` is the frame it last drew, in ms into Stan's loops, for the still that follows it. */
  readonly onCheered?: (at: number) => void;
  /**
   * The load failed (Fire's `Failed`): "Your library isn't ready yet", the error, and a button that has focus. `onRetry` is Retry, or
   * "Sign in again" when `signIn` (a refused sign-in cannot be retried). `onBack` adds Back after Retry (a Vega addition: Fire's only way out
   * is the platform's Back, and the failed screen here has always had Back to sign out). Ignored while `cheering`.
   */
  readonly failure?: {
    readonly message: string;
    /** The details line under the message (Fire's error table). */
    readonly details?: string;
    readonly onRetry: () => void;
    readonly signIn: boolean;
    readonly onBack?: () => void;
  };
}

export const FirstSyncScreen = ({
  progress,
  cheering = false,
  still = false,
  onCheered,
  failure,
}: FirstSyncScreenProps) => {
  const styles = useScaledStyles(stylesFor);
  const type = useSetupType();
  const reported = phaseOf(progress);
  // Nothing has come for a while: the line says it is waiting. Any progress takes it back.
  const [waited, setWaited] = useState(false);
  const failed = cheering ? undefined : failure;
  // A failure ends the wait, so a Retry starts afresh (Fire `onRetry`): an empty bar and the 15 seconds again.
  const starting = !cheering && !failed && reported.kind === "Starting";
  useEffect(() => {
    if (!starting) {
      setWaited(false);
      return;
    }
    const id = setTimeout(() => setWaited(true), WAITING_FOR_NETWORK_MS);
    return () => clearTimeout(id);
  }, [starting]);
  const phase: FirstSyncPhase = cheering
    ? { kind: "Done" }
    : starting && waited
      ? { kind: "WaitingForNetwork" }
      : reported;

  // The bar never goes back: the server says each library's total as that library starts, so the total can grow between libraries.
  const highWater = useRef(0);
  highWater.current = failed
    ? 0
    : Math.max(highWater.current, fractionOf(phase));
  const fraction = phase.kind === "Building" ? null : highWater.current;

  const finished = useRef(false);
  const reduced = useReducedMotion();
  const since = useRef(Date.now());
  const finish = () => {
    if (finished.current) return;
    finished.current = true;
    // With reduce motion he has been on Fire's still frame throughout.
    onCheered?.(reduced ? STILL_SECONDS * 1000 : Date.now() - since.current);
  };
  const finishRef = useRef(finish);
  finishRef.current = finish;
  const active = cheering && !still;
  useEffect(() => {
    if (!active) return;
    since.current = Date.now();
    const id = setTimeout(() => finishRef.current(), CHEER_MS);
    const sub = addBackListener(() => {
      finishRef.current();
      return true;
    });
    return () => {
      clearTimeout(id);
      sub.remove();
    };
  }, [active]);
  // Any key but a release skips the cheer (the remote's volume is the platform's, not this screen's).
  useTVEventHandler(
    unlessOpening((event) => {
      if (active && event.eventKeyAction !== 1) finishRef.current();
    }),
  );

  // Fire holds Back while the first sync runs (its #1083): a stray press does not leave the app. Fire lets go while the channels
  // build, having saved the library by then; this app saves it only after, so it holds until the cheer or a failure.
  const holdsBack = !cheering && !failed;
  useEffect(() => {
    if (!holdsBack) return;
    const sub = addBackListener(() => true);
    return () => sub.remove();
  }, [holdsBack]);
  const cue = firstSyncCue(failed ? "Failed" : phase.kind);
  return (
    <SetupScaffold cue={cue} scrollable={failed !== undefined}>
      {failed ? (
        <>
          <Text style={[styles.headline, type.headline]} role="heading">
            Your library isn’t ready yet
          </Text>
          <ProblemLine
            message={failed.message}
            details={failed.details}
            testID="first-sync-error"
          />
          <SetupButton
            label={failed.signIn ? "Sign in again" : "Retry"}
            onPress={failed.onRetry}
            preferred
            testID="first-sync-retry"
          />
          {failed.onBack !== undefined && (
            <SetupButton
              label="Back"
              hint="Returns to sign-in"
              onPress={failed.onBack}
            />
          )}
        </>
      ) : phase.kind === "Building" ? (
        <>
          <Text
            style={[styles.headline, type.headline]}
            role="heading"
            aria-live="polite"
          >
            Building your channels…
          </Text>
          <Bar fraction={null} description="Building your channels…" />
        </>
      ) : phase.kind === "Done" ? (
        <>
          <Pressable
            role="heading"
            aria-label="Your library is ready"
            hasTVPreferredFocus={!still}
            focusable={!still}
            onPress={finish}
          >
            <Text style={[styles.headline, type.headline]}>
              Your library is ready
            </Text>
          </Pressable>
          <BodyText muted>Tuning in…</BodyText>
          <Bar fraction={1} description="100 percent" />
        </>
      ) : (
        <>
          <Text style={[styles.headline, type.headline]} role="heading">
            Getting your library ready
          </Text>
          <BodyText muted>
            This only happens once and can take a few minutes.
          </BodyText>
          <Bar fraction={fraction} description={progressDescription(phase)} />
          <View aria-hidden>
            <BodyText>{countLine(phase)}</BodyText>
          </View>
          {fraction !== null && Math.floor(fraction * 4) > 0 && (
            // Said at each quarter (Fire `Announcement`): 25, 50, 75 and 100 percent, by a polite region that draws nothing.
            <View
              aria-live="polite"
              aria-label={`${Math.floor(fraction * 4) * 25} percent`}
              style={styles.announce}
              testID="first-sync-announce"
            />
          )}
        </>
      )}
    </SetupScaffold>
  );
};

/** A plain bar with no animation of its own; a null `fraction` is a bar with no known end (an empty track). */
const Bar = ({
  fraction,
  description,
}: {
  readonly fraction: number | null;
  readonly description: string;
}) => {
  const styles = useScaledStyles(stylesFor);
  const percent = fraction === null ? undefined : Math.round(fraction * 100);
  return (
    <View
      role="progressbar"
      aria-label={description}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      style={styles.track}
      testID="first-sync-bar"
    >
      {fraction !== null && (
        <View style={[styles.fill, { width: `${percent ?? 0}%` }]} />
      )}
    </View>
  );
};

const BAR_HEIGHT = 12;

const stylesFor = (c: GuideColors, dp: (n: number) => number) =>
  StyleSheet.create({
    headline: { color: c.textPrimary },
    track: {
      width: "100%",
      height: dp(BAR_HEIGHT),
      borderRadius: dp(BAR_HEIGHT / 2),
      overflow: "hidden",
      backgroundColor: c.card,
    },
    fill: { height: "100%", backgroundColor: c.focusFill },
    announce: { width: 0, height: 0 },
  });
