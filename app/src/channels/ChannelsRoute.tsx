// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { addBackListener } from "../stan/openingGate";
import { StepsCancelled } from "@stationbreak/core";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { StyleSheet, View } from "react-native";
import { Text } from "../layout/Text";
import type { LineupResult } from "../data/lineupSource";
import { hiddenReasons } from "../data/plan";
import { useSafeInsets } from "../layout/ScreenFitContext";
import type { GuideColors } from "../layout/guideTheme";
import { useThemedStyles } from "../layout/useThemedStyles";
import { ChannelsScreen } from "./ChannelsScreen";
import { failedText, type ChannelsContext } from "./channelsModel";
import { numberOfChannel, replanned } from "./replanned";
import type { ViewerChoices } from "./viewerChoices";
import {
  ChoicesWriter,
  choicesSettled,
  readLimited,
  type ChoicesKeeper,
} from "./choicesWriter";

export type { ChoicesKeeper };

// The Channels screen over a loaded lineup (issue #89): opens over the viewer's stored choices, stores each change as
// it is made, and on close hands back the lineup planned again with them (and the channel to watch, if the viewer chose
// Watch). Where the choices are kept is the caller's: `store` is null for demo data, whose choices last as long as the
// screen does.

export interface ChannelsRouteProps {
  readonly run: LineupResult;
  readonly store: ChoicesKeeper | null;
  /** True for a server lineup, whose changes must be stored: with no keeper for one, the screen says so. */
  readonly mustStore: boolean;
  /**
   * The screen closed: `run` is the lineup to play, `watch` the number to tune. A change the viewer made is planned again in the
   * background: with no Watch the screen closes at once on the old lineup and `onReplanning`'s settles with the new one (the guide
   * reloads in place, as the Fire's does); with Watch the close waits for it, so the number is the new lineup's.
   */
  readonly onDone: (run: LineupResult, watch: number | null) => void;
  /** A replan has started (at a reset, or on close): the lineup under the screen takes it when it lands. */
  readonly onReplanning?: (replanning: Promise<LineupResult>) => void;
}

export function ChannelsRoute(props: ChannelsRouteProps): React.JSX.Element {
  // The loading line and the could-not-be-saved note keep to the safe area of the viewer's screen fit (S3b).
  const insets = useSafeInsets();
  const styles = useThemedStyles(stylesFor);
  const { run, onDone, onReplanning, mustStore } = props;
  const [opened, setOpened] = useState<ViewerChoices | null>(null);
  const latest = useRef<ViewerChoices>([]);
  const changed = useRef(false);
  // The "Use my collections" switch once the viewer has turned it on this screen; undefined while they have not.
  const household = useRef<boolean | undefined>(undefined);
  // Reset channels was chosen and no change has been stored since: the plan starts from nothing, whatever the switch says.
  const reset = useRef(false);
  const watchId = useRef<string | null>(null);
  // A reset plans at once, the screen staying up to say so (Fire "Choosing channels…"); it closes when that lands, or on Back.
  const resetting = useRef<Promise<LineupResult> | null>(null);
  const [choosing, setChoosing] = useState(false);
  useEffect(
    () => () => {
      // Taken away meanwhile (Family Mode, sign-out): there is no screen left to close.
      resetting.current = null;
    },
    [],
  );
  // Why changes are not being stored: a write failed ("save"), or what is stored could not be read, so nothing may be
  // changed or written over it: the read failed ("unread", Fire's read-only lineup) or took too long ("slow"). Or a
  // replan was rejected with the screen up ("replan", Fire's `Failed`). Null while all is well.
  const [failed, setFailed] = useState<
    "save" | "replan" | "unread" | "slow" | null
  >(null);
  // Read once, when the screen opens: the caller may hand in a new keeper object on every render.
  const opening = useRef(props.store);
  // Made before the read, so the read's answer can always reach it; a new one for every opening of the screen.
  const writer = useRef<ChoicesWriter | null>(null);
  writer.current ??= new ChoicesWriter(opening.current, mustStore, () =>
    setFailed((was) => (was === "unread" || was === "slow" ? was : "save")),
  );
  // A new change, or a row opened, takes the last failure's line down (Fire clears its message then).
  const clearFailed = useCallback(() => {
    setFailed((was) => (was === "save" || was === "replan" ? null : was));
  }, []);

  useEffect(() => {
    let live = true;
    const keeper = opening.current;
    // After every change an earlier opening of the screen handed in, so this one never reads an older list.
    let slow = false;
    const read = choicesSettled().then(() =>
      keeper === null
        ? []
        : readLimited(keeper, () => {
            slow = true;
          }),
    );
    read
      .catch(() => null)
      .then((stored) => {
        if (!live) return;
        // A read that failed or timed out leaves what is stored unknown: the screen opens on no choices, saves nothing (it
        // would overwrite the record) and says so.
        // With no store at all there is nothing to overwrite: it opens on none (or on what this run remembers, which
        // `readLimited` already answered) and each change says it could not be saved.
        if (stored === null && keeper?.storeMissing?.() !== true) {
          writer.current?.refuseToStore();
          setFailed(slow ? "slow" : "unread");
        }
        const choices = stored ?? [];
        latest.current = choices;
        setOpened(choices);
      });
    return () => {
      live = false;
    };
  }, []);

  const ctx: ChannelsContext = useMemo(
    () => ({
      lineup: run.lineup,
      hidden: hiddenReasons(run.days),
      nowMs: BigInt(Date.now()),
      boundaryMs: run.boundaryMs,
    }),
    [run],
  );

  const onSave = useCallback(
    (choices: ViewerChoices) => {
      latest.current = choices;
      changed.current = true;
      reset.current = false;
      clearFailed();
      writer.current?.save(choices);
    },
    [clearFailed],
  );

  const onReset = useCallback(() => {
    const before = {
      choices: latest.current,
      changed: changed.current,
      reset: reset.current,
    };
    latest.current = [];
    changed.current = true;
    reset.current = true;
    // Fire's reset clears the message; before the write, so a failure of this one still shows.
    clearFailed();
    writer.current?.reset();
    // After the stored record is gone, so forgetting it cannot take the new lineup with it.
    const next = choicesSettled().then(() =>
      replanned(run, [], BigInt(Date.now()), household.current, true),
    );
    resetting.current = next;
    setChoosing(true);
    onReplanning?.(next);
    const close = () => {
      if (resetting.current !== next) return;
      resetting.current = null;
      onDone(run, null);
    };
    next.then(close, () => {
      if (resetting.current !== next) return;
      resetting.current = null;
      setChoosing(false);
      setFailed("replan");
      // "Nothing was changed": the choices the reset forgot are stored again.
      latest.current = before.choices;
      changed.current = before.changed;
      reset.current = before.reset;
      writer.current?.save(before.choices);
    });
  }, [run, onDone, onReplanning, clearFailed]);

  const onHousehold = useCallback(
    (on: boolean) => {
      household.current = on;
      changed.current = true;
      clearFailed();
    },
    [clearFailed],
  );

  const onWatch = useCallback((channelId: string) => {
    watchId.current = channelId;
  }, []);

  const onClose = useCallback(() => {
    const id = watchId.current;
    // Back while a reset plans: the replan is already on its way to the live screen.
    if (resetting.current !== null) {
      resetting.current = null;
      onDone(run, null);
      return;
    }
    // Fire's Back takes the line down first; the next one closes.
    if (failed === "replan") {
      setFailed(null);
      return;
    }
    if (!changed.current) {
      onDone(run, id === null ? null : numberOfChannel(run, id));
      return;
    }
    const next = replanned(
      run,
      latest.current,
      BigInt(Date.now()),
      household.current,
      reset.current,
    );
    onReplanning?.(next);
    if (id === null) {
      onDone(run, null);
      return;
    }
    // A replan a later close superseded is that close's to hand back.
    next.then(
      (planned) => onDone(planned, numberOfChannel(planned, id)),
      (error: unknown) => {
        if (error instanceof StepsCancelled) return;
        watchId.current = null;
        setFailed("replan");
      },
    );
  }, [run, onDone, onReplanning, failed]);

  // Back while the stored choices are read closes the screen with nothing changed (the screen itself is not up yet).
  useEffect(() => {
    if (opened !== null) return undefined;
    const sub = addBackListener(() => {
      onDone(run, null);
      return true;
    });
    return () => sub.remove();
  }, [opened, onDone, run]);

  if (opened === null) {
    return (
      <View style={styles.screen}>
        <Text
          style={[
            styles.text,
            { marginLeft: insets.left, marginTop: insets.top },
          ]}
        >
          Loading channels...
        </Text>
      </View>
    );
  }
  return (
    <View style={styles.screen}>
      <ChannelsScreen
        ctx={ctx}
        choices={opened}
        choosing={choosing}
        onSave={onSave}
        onReset={onReset}
        onHousehold={onHousehold}
        onWatch={onWatch}
        onClose={onClose}
        notice={
          failed === "save"
            ? "Couldn't save that change. Try again."
            : failed === "replan"
              ? failedText()
              : null
        }
        readOnly={
          failed === "unread"
            ? "Channels can't be changed on this TV until the app is updated."
            : failed === "slow"
              ? "Channels are still getting ready. Try again in a moment."
              : null
        }
        onSelectRow={clearFailed}
      />
    </View>
  );
}

// The route has no ground of its own: the live screen under it paints the page colour and keeps the picture's hole clear (#473), so
// an opaque fill here would cover the picture. The loading line is the viewer's primary text. (The could-not-be-saved note is drawn by the
// screen, under its title.)
const stylesFor = (c: GuideColors) =>
  StyleSheet.create({
    screen: { flex: 1 },
    text: { color: c.textPrimary, fontSize: 32 },
  });
