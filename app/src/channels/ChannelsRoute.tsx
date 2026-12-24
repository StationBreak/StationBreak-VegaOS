// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { EditChannelScreen } from "./EditChannelScreen";
import { NewChannelScreen } from "./NewChannelScreen";
import {
  SAVING,
  createPlan,
  deletePlan,
  newDraft,
  draftEdit,
  reshufflePlan,
  savePlan,
} from "./channelEdit";
import { addBackListener } from "../stan/openingGate";
import {
  freeNumbers,
  isStepsCancelled,
  type ChannelEdit,
  type Lineup,
  channelId,
  type BuildPlan,
  type BuildRefusal,
  type LineupEdit,
  type ChannelDraft,
  type ChannelId,
} from "@stationbreak/core";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { StyleSheet, View, useWindowDimensions } from "react-native";
import { Text } from "../layout/Text";
import type { LineupResult } from "../data/lineupSource";
import { currentDays } from "../data/liveDays";
import { hiddenReasons } from "../data/plan";
import { useCoverPictureLabel } from "../guide/labelCover";
import { useGuideColors } from "../layout/GuideThemeContext";
import { pictureRect } from "../layout/pictureRect";
import { useSafeInsets } from "../layout/ScreenFitContext";
import { PictureSurround } from "./PictureSurround";
import type { GuideColors } from "../layout/guideTheme";
import { useThemedStyles } from "../layout/useThemedStyles";
import { ChannelsScreen } from "./ChannelsScreen";
import {
  copyPlan,
  copyRandom,
  copySummary,
  draftCopy,
  type ChannelCopy,
} from "./channelCopy";
import { CopyChannelScreen } from "./CopyChannelScreen";
import { failedText, type ChannelsContext, NEW_FOCUS } from "./channelsModel";
import { bandFullLine } from "./familyText";
import { numberOfChannel, replanned } from "./replanned";
import type { ViewerChoices } from "./viewerChoices";
import {
  ChoicesWriter,
  choicesSettled,
  readLimited,
  type ChoicesKeeper,
} from "./choicesWriter";

export type { ChoicesKeeper };

// Every `run.edit` and reset handed in so far, over all openings of the screen: each edit starts after what is before it,
// and a replan or a newly opened screen after all of them.
let edits: Promise<unknown> = Promise.resolve();
// The stored lineup as last saved from a screen over `run`, which stays behind it until the replan lands.
const saved = new WeakMap<LineupResult, Lineup>();
// The "Use my collections" switch turned on a screen over `run`. Only a replan keeps it, and a later screen's replan
// supersedes the one that carries it, so that one must carry it too.
const switched = new WeakMap<LineupResult, boolean>();

// The Channels screen over a loaded lineup (issue #89): stores each change as it is made, and on close hands back the
// lineup planned again with them (and the channel to watch, if the viewer chose Watch). A run with `edit` saves each change
// to the one stored lineup, as Fire does, and plans from it. Without it the changes are the viewer's choices, kept where the
// caller says: `store` is null for demo data, whose choices last as long as the screen does.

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
  /** The channel whose properties sheet to open on, from the guide; the screen closes when the sheet does. */
  readonly about?: string;
}

const NO_CHOICES: ViewerChoices = [];

// Fire's words for a copy with no number left in its band.
// `lineup` showing the switch as last turned over `run`, when the stored lineup is what a screen edits.
function withSwitch(lineup: Lineup, run: LineupResult): Lineup {
  const on = run.edit === undefined ? undefined : switched.get(run);
  return on === undefined ? lineup : { ...lineup, useMyCollections: on };
}

// What the name step says of a change the builder refuses.
function refusalLine(reason: BuildRefusal): string {
  if (reason.kind === "invalid") {
    if (reason.problem === "nameEmpty") return "Give the channel a name.";
    if (reason.problem === "nameTooLong") return "That name is too long.";
    if (reason.problem === "noSources") return "Choose at least one source.";
    if (reason.problem === "tooManySources") return "Too many sources.";
  }
  if (reason.kind === "kidsBandFull") return bandFullLine("tots");
  if (reason.kind === "tierBandFull") return bandFullLine(reason.tier);
  return "Couldn't save the channel. Try again.";
}

export function ChannelsRoute(props: ChannelsRouteProps): React.JSX.Element {
  // The loading line and the could-not-be-saved note keep to the safe area of the viewer's screen fit (S3b).
  const insets = useSafeInsets();
  const styles = useThemedStyles(stylesFor);
  const { page } = useGuideColors();
  const pictureLeft = pictureRect(useWindowDimensions().width, insets).left;
  const { run, onDone, onReplanning, mustStore } = props;
  // Changes go to the stored lineup, so the viewer's choices are neither read nor written.
  const stored = run.edit !== undefined;
  const [opened, setOpened] = useState<ViewerChoices | null>(null);
  const latest = useRef<ViewerChoices>([]);
  const changed = useRef(false);
  // The "Use my collections" switch once the viewer has turned it on this screen; undefined while they have not.
  const household = useRef<boolean | undefined>(
    run.edit === undefined ? undefined : switched.get(run),
  );
  // A change was stored (the switch alone is not: only a replan keeps it).
  const savedChange = useRef(false);
  const watchId = useRef<string | null>(null);
  // A reset plans at once, the screen staying up to say so (Fire "Choosing channels…"); it closes when that lands, or on Back.
  const resetting = useRef<Promise<LineupResult> | null>(null);
  const [choosing, setChoosing] = useState(false);
  const mounted = useRef(true);
  useEffect(
    () => () => {
      // Taken away meanwhile (Family Mode, sign-out): there is no screen left to close.
      resetting.current = null;
      wantedCopy.current++;
      mounted.current = false;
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
  // Moves on with anything the viewer does, so a copy still being made ready is dropped instead of covering it.
  const wantedCopy = useRef(0);
  const saving = useRef(false);
  // A new change, or a row opened, takes the last failure's line down (Fire clears its message then).
  const clearFailed = useCallback(() => {
    wantedCopy.current++;
    setFailed((was) => (was === "save" || was === "replan" ? null : was));
  }, []);

  // The copy being named, over the list; then the row it was asked from.
  const [copying, setCopying] = useState<ChannelCopy | null>(null);
  // The channel on the edit sheet: a stored one by its ID, or one being made by the ID it will take.
  const [editing, setEditing] = useState<
    | { readonly id: ChannelId; readonly draft: ChannelDraft }
    | { readonly newId: string; readonly draft: ChannelDraft }
    | null
  >(null);
  const [copyProblem, setCopyProblem] = useState<string | null>(null);
  const copiedFrom = useRef<string | null>(null);
  // A stored change that failed is still drawn: the list is drawn again from the stored lineup (Fire never applies it).
  const behind = useRef(false);
  const [redrawn, setRedrawn] = useState(0);

  const fromStored = useRef(stored);
  useEffect(() => {
    let live = true;
    if (fromStored.current) {
      // Not before every change is in, so the screen never opens behind one.
      edits.then(() => {
        if (live) setOpened(NO_CHOICES);
      });
      return () => {
        live = false;
      };
    }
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
      // Read once `opened` says every change before this screen is in.
      lineup: withSwitch((opened && saved.get(run)) || run.lineup, run),
      hidden: hiddenReasons(run.days),
      nowMs: BigInt(Date.now()),
      boundaryMs: run.boundaryMs,
      canCopy: run.edit !== undefined,
    }),
    // `copying`, `editing`: the list is drawn afresh after the name step, over the lineup as it is now.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [run, opened, copying, editing, redrawn],
  );

  const onSave = useCallback(
    (choices: ViewerChoices, change: ChannelEdit) => {
      latest.current = choices;
      changed.current = true;
      clearFailed();
      const save = run.edit;
      if (save === undefined) {
        savedChange.current = true;
        writer.current?.save(choices);
        return;
      }
      const mine: Promise<void> = edits
        .then(() => save(change, BigInt(Date.now())))
        .then((outcome) => {
          if (outcome.kind !== "saved")
            throw new Error("The edit was not saved");
          saved.set(run, outcome.lineup);
          savedChange.current = true;
        })
        .catch(() => {
          behind.current = true;
          if ("id" in change) copiedFrom.current = change.id.value;
          setFailed("save");
        })
        .then(() => {
          // Not under a change still being stored: the last one in draws the list.
          if (mine !== edits || !behind.current) return;
          behind.current = false;
          setRedrawn((n) => n + 1);
        });
      edits = mine;
    },
    [run, clearFailed],
  );

  // The lineup planned again for this screen's changes: from the stored lineup once every edit is in, else with the choices.
  const planAgain = useCallback(
    (reset: boolean) => {
      const plan = (choices: ViewerChoices | null) =>
        replanned(run, choices, BigInt(Date.now()), household.current, reset);
      if (run.edit === undefined) return plan(reset ? [] : latest.current);
      const planned = edits.then(() => plan(null));
      // A reset writes the stored lineup itself, so it takes its place among the changes.
      if (reset) {
        edits = planned.then(
          (p) => saved.set(run, p.lineup),
          () => undefined,
        );
      }
      return planned;
    },
    [run],
  );

  const onReset = useCallback(() => {
    // Fire's reset clears the message.
    clearFailed();
    const next = planAgain(true);
    let done: Promise<LineupResult> = next;
    if (run.edit === undefined) {
      // Nothing is forgotten until the plan is accepted, also when this screen has closed by then.
      const made =
        writer.current?.reset(next.then((planned) => () => planned.keep?.())) ??
        Promise.resolve(false);
      // As Fire's, the reset is over once it is stored: one that could not be leaves the lineup as it was.
      done = next.then(async (planned) => {
        if (!(await made)) throw new Error("The reset was not saved");
        return planned;
      });
    }
    resetting.current = done;
    setChoosing(true);
    onReplanning?.(done);
    done.then(
      () => {
        if (resetting.current !== done) return;
        resetting.current = null;
        onDone(run, null);
      },
      (error: unknown) => {
        if (resetting.current !== done || isStepsCancelled(error)) return;
        resetting.current = null;
        setChoosing(false);
        // A failed save has already put its own line up. A reset of the stored lineup rejects when it cannot be stored.
        setFailed((was) => was ?? (run.edit === undefined ? "replan" : "save"));
      },
    );
  }, [run, onDone, onReplanning, clearFailed, planAgain]);

  const onHousehold = useCallback(
    (on: boolean) => {
      household.current = on;
      switched.set(run, on);
      changed.current = true;
      clearFailed();
    },
    [run, clearFailed],
  );

  const onWatch = useCallback((channelId: string) => {
    watchId.current = channelId;
  }, []);

  const onClose = useCallback(() => {
    wantedCopy.current++;
    const id = watchId.current;
    // Back while a reset plans: the replan is already on its way to the live screen.
    if (resetting.current !== null) {
      resetting.current = null;
      onDone(run, null);
      return;
    }
    // Fire's Back takes the line down first; the next one closes.
    // Not over the name step, whose save closes through here.
    if (failed === "replan" && copying === null && editing === null) {
      setFailed(null);
      return;
    }
    if (!changed.current) {
      onDone(run, id === null ? null : numberOfChannel(run, id));
      return;
    }
    const next = planAgain(false);
    onReplanning?.(next);
    if (id === null) {
      onDone(run, null);
      return;
    }
    // A replan a later close superseded is that close's to hand back.
    next.then(
      (planned) => onDone(planned, numberOfChannel(planned, id)),
      (error: unknown) => {
        if (isStepsCancelled(error)) return;
        // The changes are stored, so "Nothing was changed" would be untrue: close, as Fire does after a change. Fire tunes the
        // channel; the old lineup can only tune one it already has on, else the picture stays as it is.
        if (savedChange.current) {
          const channel = run.lineup.channels.find((c) => c.id.value === id);
          onDone(
            run,
            channel?.state === "on" ? numberOfChannel(run, id) : null,
          );
          return;
        }
        // Only the switch, which was not kept.
        switched.delete(run);
        household.current = undefined;
        changed.current = false;
        watchId.current = null;
        setFailed("replan");
      },
    );
  }, [run, onDone, onReplanning, failed, planAgain, copying, editing]);

  const onCopy = useCallback(
    (id: string) => {
      clearFailed();
      copiedFrom.current = id;
      const wanted = wantedCopy.current;
      // Not before every change is in, so the free number is free.
      Promise.all([copyRandom(), edits])
        .then(([random]) => {
          if (wanted !== wantedCopy.current) return;
          const lineup = saved.get(run) ?? run.lineup;
          const copy = draftCopy(lineup, channelId(id), random);
          if (copy === null) throw new Error("The channel cannot be copied");
          setCopyProblem(null);
          setCopying(copy);
        })
        .catch(() => {
          if (wanted === wantedCopy.current) setFailed("save");
        });
    },
    [run, clearFailed],
  );

  // One stored change of the name step, after every earlier one: `done` once it is in, else why not on the step.
  const store = useCallback(
    (edit: LineupEdit, tier: ChannelDraft["tier"], done: () => void) => {
      const save = run.edit;
      if (save === undefined) return;
      saving.current = true;
      setCopyProblem(SAVING);
      const stored = edits.then(async () => {
        const outcome = await save(edit, BigInt(Date.now()));
        if (outcome.kind === "saved") saved.set(run, outcome.lineup);
        return outcome;
      });
      edits = stored.then(
        () => undefined,
        () => undefined,
      );
      const failed = (text: string) => {
        saving.current = false;
        setCopyProblem(text);
      };
      stored.then(
        (outcome) => {
          if (outcome.kind !== "saved") {
            const why =
              outcome.kind === "refused" ? outcome.refusal.kind : null;
            failed(
              why === "noFreeNumber"
                ? bandFullLine(tier)
                : why === "lastOn"
                  ? "Keep at least one channel on."
                  : "Couldn't save the channel. Try again.",
            );
            return;
          }
          if (!mounted.current) return;
          changed.current = true;
          savedChange.current = true;
          done();
        },
        () => failed("Couldn't save the channel. Try again."),
      );
    },
    [run],
  );

  const onSaveCopy = useCallback(
    (name: string) => {
      // Once only: a second press would ask for the same new ID, which is then taken.
      if (copying === null || saving.current) return;
      const plan = copyPlan(saved.get(run) ?? run.lineup, copying, name);
      if (plan.kind === "refused") {
        setCopyProblem(refusalLine(plan.reason));
        return;
      }
      // Up until the replan lands, so say why.
      store(plan.edit, copying.draft.tier, () => {
        watchId.current = plan.id.value;
        onClose();
      });
    },
    [run, copying, onClose, store],
  );

  const onEdit = useCallback(
    (id: string) => {
      clearFailed();
      copiedFrom.current = id;
      const wanted = wantedCopy.current;
      // Not before every change is in.
      edits.then(() => {
        if (wanted !== wantedCopy.current) return;
        const target = channelId(id);
        const draft = draftEdit(
          saved.get(run) ?? run.lineup,
          target,
          run.library,
        );
        if (draft === null) {
          setFailed("save");
          return;
        }
        setCopyProblem(null);
        setEditing({ id: target, draft });
      });
    },
    [run, clearFailed],
  );

  // A save or a delete of the channel being edited: the list comes back once it is stored.
  const storeEdit = useCallback(
    (plan: BuildPlan, tier: ChannelDraft["tier"]) => {
      if (editing === null || saving.current) return;
      if (plan.kind === "refused") {
        setCopyProblem(refusalLine(plan.reason));
        return;
      }
      store(plan.edit, tier, () => {
        saving.current = false;
        setEditing(null);
      });
    },
    [editing, store],
  );

  const onNew = useCallback(() => {
    clearFailed();
    // Back returns to New channel (Fire).
    copiedFrom.current = NEW_FOCUS;
    const wanted = wantedCopy.current;
    // Not before every change is in, so the free number is free.
    Promise.all([copyRandom(), edits])
      .then(([random]) => {
        if (wanted !== wantedCopy.current) return;
        const lineup = saved.get(run) ?? run.lineup;
        setCopyProblem(null);
        setEditing({
          newId: random.newId,
          draft: newDraft(lineup, random.seed),
        });
      })
      .catch(() => {
        if (wanted === wantedCopy.current) setFailed("save");
      });
  }, [run, clearFailed]);

  // Save and watch, as a copy is.
  const storeNew = useCallback(
    (plan: BuildPlan, tier: ChannelDraft["tier"]) => {
      if (editing === null || saving.current) return;
      if (plan.kind === "refused") {
        setCopyProblem(refusalLine(plan.reason));
        return;
      }
      store(plan.edit, tier, () => {
        watchId.current = plan.id.value;
        onClose();
      });
    },
    [editing, store, onClose],
  );

  // The new seed is stored at once, and the sheet stays (Fire).
  const onReshuffle = useCallback(() => {
    if (editing === null || !("id" in editing) || saving.current) return;
    // From here: a second press must not start over this one.
    saving.current = true;
    setCopyProblem(SAVING);
    const failed = (text: string) => {
      saving.current = false;
      setCopyProblem(text);
    };
    copyRandom().then(
      ({ seed }) => {
        const plan = reshufflePlan(
          saved.get(run) ?? run.lineup,
          editing.id,
          seed,
        );
        if (plan.kind === "refused") {
          failed(refusalLine(plan.reason));
          return;
        }
        store(plan.edit, editing.draft.tier, () => {
          saving.current = false;
          setCopyProblem("Saved");
        });
      },
      () => failed("Couldn't save the channel. Try again."),
    );
  }, [editing, run, store]);

  // Not while it saves: the copy would then be made and tuned after the viewer had backed out of it.
  const onLeaveCopy = useCallback(() => {
    if (saving.current) return;
    setCopying(null);
    setEditing(null);
  }, []);

  // A builder page over the guide has the picture to itself.
  useCoverPictureLabel(
    props.about !== undefined && (editing !== null || copying !== null),
  );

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
    // Over the guide nothing is said while the choices are read.
    if (props.about !== undefined) return <View />;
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
  // From the guide's About sheet the guide stays drawn behind this route, so a builder page covers it, all but the
  // picture.
  const cover =
    props.about === undefined ? null : (
      <>
        <View style={[styles.cover, { width: pictureLeft }]} />
        <PictureSurround color={page} />
      </>
    );
  if (editing !== null) {
    const lineup = () => saved.get(run) ?? run.lineup;
    return (
      <View style={styles.screen}>
        {cover}
        {"id" in editing ? (
          <EditChannelScreen
            draft={editing.draft}
            library={run.library}
            preview={{ lineup, editing: editing.id }}
            numbers={(tier) => freeNumbers(lineup(), tier, editing.id)}
            message={copyProblem}
            onSave={(draft) =>
              storeEdit(savePlan(lineup(), editing.id, draft), draft.tier)
            }
            onReshuffle={onReshuffle}
            onDelete={() =>
              storeEdit(deletePlan(lineup(), editing.id), editing.draft.tier)
            }
            onBack={onLeaveCopy}
          />
        ) : (
          <NewChannelScreen
            draft={editing.draft}
            library={run.library}
            preview={{ lineup, editing: null }}
            numbers={(tier) => freeNumbers(lineup(), tier)}
            message={copyProblem}
            onSave={(draft) =>
              storeNew(createPlan(lineup(), draft, editing.newId), draft.tier)
            }
            onBack={onLeaveCopy}
          />
        )}
      </View>
    );
  }
  if (copying !== null) {
    return (
      <View style={styles.screen}>
        {cover}
        <CopyChannelScreen
          name={copying.draft.name}
          number={copying.draft.number}
          summary={copySummary(copying.draft, run.library)}
          problem={copyProblem}
          onSave={onSaveCopy}
          onBack={onLeaveCopy}
        />
      </View>
    );
  }
  return (
    <View style={styles.screen}>
      <ChannelsScreen
        key={redrawn}
        ctx={ctx}
        // Read as the sheet opens: a run kept past its day's end holds that day still.
        days={() => currentDays(run.days, run.daysAt, Date.now())}
        describe={run.describe}
        library={run.library}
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
        onCopy={onCopy}
        onEdit={onEdit}
        onNew={onNew}
        focus={copiedFrom.current}
        about={props.about}
      />
    </View>
  );
}

// The route has no ground of its own: the live screen under it paints the page colour and keeps the picture's hole
// clear (#473), so an opaque fill here would cover the picture. The exception is `cover`, left of the picture under a
// builder page over the guide (`PictureSurround` does the rest). The loading line is the viewer's primary text. (The could-not-be-saved note is drawn by the
// screen, under its title.)
const stylesFor = (c: GuideColors) =>
  StyleSheet.create({
    screen: { flex: 1 },
    cover: {
      position: "absolute",
      left: 0,
      top: 0,
      bottom: 0,
      backgroundColor: c.page,
    },
    text: { color: c.textPrimary, fontSize: 32 },
  });
