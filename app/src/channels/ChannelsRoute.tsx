// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { EditChannelScreen } from "./EditChannelScreen";
import { NewChannelScreen } from "./NewChannelScreen";
import {
  SAVING,
  createPlan,
  namedDraft,
  deletePlan,
  newDraft,
  draftEdit,
  reshufflePlan,
  savePlan,
} from "./channelEdit";
import { addBackListener } from "../stan/openingGate";
import {
  buildRefusalOf,
  freeNumbers,
  isStepsCancelled,
  StepsCancelled,
  type ChannelEdit,
  type Lineup,
  channelId,
  type BuildPlan,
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
import {
  GuideColorsOverride,
  useGuideTheme,
} from "../layout/GuideThemeContext";
import { pictureRect } from "../layout/pictureRect";
import { useSafeInsets } from "../layout/ScreenFitContext";
import { PictureSurround } from "./PictureSurround";
import {
  GUIDE_COLORS,
  type GuideColors,
  type GuideTheme,
} from "../layout/guideTheme";
import { SET_COLORS } from "../layout/setTheme";
import { SetLookContext } from "../setup/SetupFrame";
import { useScaledStyles } from "../layout/useScaledStyles";
import { ChannelsScreen } from "./ChannelsScreen";
import { copyRandom, draftCopy } from "./channelCopy";
import {
  failedText,
  focusAfterDelete,
  rowsOf,
  type ChannelsContext,
  NEW_FOCUS,
} from "./channelsModel";
import { refusalLine } from "./familyText";
import { channelAt, numberOfChannel, replanned } from "./replanned";
import { useNamedLibrary, type ReadLibraries } from "./useNamedLibrary";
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
// The lineup a change over `run` starts from.
const lineupNow = (run: LineupResult): Lineup => saved.get(run) ?? run.lineup;
// The "Use my collections" switch turned on a screen over `run`. Only a replan keeps it, and a later screen's replan
// supersedes the one that carries it, so that one must carry it too.
const switched = new WeakMap<LineupResult, boolean>();
// Moves on with every change, so a plan asked for before the latest one is never put up over it. One count over all
// openings of the screen, as `edits` is: a screen opened again must outdate the plan the last one asked for.
let changes = 0;

// A New, Copy or Edit that waits says so once the wait is long enough to read, and gives up after Fire's `ACCESS_WAIT`.
export const BUILDER_LINE_MS = 250;
export const BUILDER_WAIT_MS = 10_000;

// The Channels screen over a loaded lineup (issue #89): stores each change as it is made and plans the lineup again with
// it at once, as Fire does; on close it hands back that plan, or makes one for a change not yet planned (and tunes the
// channel, if the viewer chose Watch). A run with `edit` saves each change to the one stored lineup, as Fire does, and
// plans from it. Without it the changes are the viewer's choices, kept where the caller says: `store` is null for demo
// data, whose choices last as long as the screen does.

export interface ChannelsRouteProps {
  readonly run: LineupResult;
  /** The server's libraries, for their names; null when they can't be read. Absent with no server. */
  readonly libraries?: ReadLibraries;
  readonly store: ChoicesKeeper | null;
  /** True for a server lineup, whose changes must be stored: with no keeper for one, the screen says so. */
  readonly mustStore: boolean;
  /**
   * The screen closed: `run` is the lineup to play, `watch` the number to tune. A change the viewer made is planned again in the
   * background: with no Watch the screen closes at once on the old lineup and `onReplanning`'s settles with the new one (the guide
   * reloads in place, as the Fire's does); with Watch the close waits for it, so the number is the new lineup's.
   */
  readonly onDone: (run: LineupResult, watch: number | null) => void;
  /** A replan has started (at a change, at a reset, or on close): the lineup under the screen takes it when it lands. */
  readonly onReplanning?: (
    replanning: Promise<LineupResult>,
    /** The channels the viewer switched on over this run, for the notice that they are on the air. */
    switchedOn: ReadonlySet<string>,
  ) => void;
  /** The channel whose properties sheet to open on, from the guide; the screen closes when the sheet does. */
  readonly about?: string;
  /** The number of the channel the live screen is on: the list opens on its row (Fire). */
  readonly playing?: number;
  /** Holds, while this screen is up, the way to close it from outside: the app going to the background. */
  readonly leaveRef?: React.MutableRefObject<(() => void) | null>;
}

// Per run, so a screen opened again before the replan lands still tells of them.
const switchedOnOver = new WeakMap<LineupResult, Set<string>>();
const switchedOnOf = (run: LineupResult): Set<string> => {
  const held = switchedOnOver.get(run) ?? new Set<string>();
  switchedOnOver.set(run, held);
  return held;
};

const NO_CHOICES: ViewerChoices = [];

const NOT_READY = "Channels are still getting ready. Try again in a moment.";
// Fire `builder_open_failed`.
const OPEN_FAILED = "Couldn't open that channel. Nothing was changed.";

// `lineup` showing the switch as last turned over `run`, when the stored lineup is what a screen edits.
function withSwitch(lineup: Lineup, run: LineupResult): Lineup {
  const on = run.edit === undefined ? undefined : switched.get(run);
  return on === undefined ? lineup : { ...lineup, useMyCollections: on };
}

export function ChannelsRoute(props: ChannelsRouteProps): React.JSX.Element {
  // The loading line and the could-not-be-saved note keep to the safe area of the viewer's screen fit (S3b).
  const insets = useSafeInsets();
  const styles = useScaledStyles(stylesFor);
  const { theme } = useGuideTheme();
  const pictureLeft = pictureRect(useWindowDimensions().width, insets).left;
  const { run, onDone, onReplanning, mustStore } = props;
  // The library the screens name sources by: the run's, with the server's library names once read.
  const library = useNamedLibrary(run.library, props.libraries);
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
  // A reset plans at once, the screen saying so until it lands (Fire "Choosing channels…"); Back meanwhile closes it.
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
    "save" | "replan" | "unread" | "slow" | "notReady" | "open" | null
  >(null);
  // Read once, when the screen opens: the caller may hand in a new keeper object on every render.
  const opening = useRef(props.store);
  // Made before the read, so the read's answer can always reach it; a new one for every opening of the screen.
  const writer = useRef<ChoicesWriter | null>(null);
  writer.current ??= new ChoicesWriter(opening.current, mustStore, () =>
    setFailed((was) => (was === "unread" || was === "slow" ? was : "save")),
  );
  // Moves on with anything the viewer does, so a builder still being made ready is dropped instead of covering it.
  const wantedCopy = useRef(0);
  // True while a builder asked for has been waiting long enough to say so (Fire `gettingReady`).
  const [waiting, setWaiting] = useState(false);
  const dropBuilder = useCallback(() => {
    wantedCopy.current++;
    setWaiting(false);
  }, []);
  // The close still waiting for its replan: a later close, or a builder opened meanwhile, takes its place.
  const wantedClose = useRef(0);
  const supersedeClose = useCallback(() => {
    wantedClose.current++;
    watchId.current = null;
    closed.current = false;
  }, []);
  const saving = useRef(false);
  // The screen has closed, or waits to for Watch: the close's own replan has every change.
  const closed = useRef(false);
  // The replan of the latest change, so that Back does not start it over; `landed` is what it answered.
  const applied = useRef<{
    readonly at: number;
    readonly next: Promise<LineupResult>;
    landed?: LineupResult;
  } | null>(null);
  // A new change, or a row opened, takes the last failure's line down (Fire clears its message then).
  const clearFailed = useCallback(() => {
    dropBuilder();
    setFailed((was) => (was === "unread" || was === "slow" ? was : null));
  }, [dropBuilder]);
  // Opens a builder with what `work` answers, unless the viewer has done something else by then.
  const awaitBuilder = useCallback(
    <T,>(work: Promise<T>, open: (value: T) => void) => {
      const wanted = wantedCopy.current;
      const current = () => wanted === wantedCopy.current;
      const line = setTimeout(() => {
        if (current()) setWaiting(true);
      }, BUILDER_LINE_MS);
      const giveUp = setTimeout(() => {
        if (!current()) return;
        dropBuilder();
        setFailed("notReady");
      }, BUILDER_WAIT_MS);
      const settled = () => {
        clearTimeout(line);
        clearTimeout(giveUp);
        if (current()) setWaiting(false);
      };
      work
        .then((value) => {
          settled();
          if (current()) open(value);
        })
        .catch(() => {
          settled();
          if (current()) setFailed("open");
        });
    },
    [dropBuilder],
  );

  // The channel in the builder, over the list: a stored one by its ID, or one being made by the ID it will take, with
  // the channel it copies, if any.
  const [editing, setEditing] = useState<
    | { readonly id: ChannelId; readonly draft: ChannelDraft }
    | {
        readonly newId: string;
        readonly origin?: ChannelId;
        readonly from?: string | null;
        readonly draft: ChannelDraft;
      }
    | null
  >(null);
  const [copyProblem, setCopyProblem] = useState<string | null>(null);
  // Starts on the playing channel; later, on the row a builder or a redraw came from.
  const copiedFrom = useRef<string | null>(
    props.playing === undefined ? null : channelAt(run, props.playing),
  );
  // A stored change that failed is still drawn: the list is drawn again from the stored lineup (Fire never applies it).
  const behind = useRef(false);
  const [redrawn, setRedrawn] = useState(0);

  const fromStored = useRef(stored);
  // True once the wait for the changes before this screen has been long enough to say so (#759).
  const [behindEdits, setBehindEdits] = useState(false);
  useEffect(() => {
    let live = true;
    if (fromStored.current) {
      const line = setTimeout(() => setBehindEdits(true), BUILDER_WAIT_MS);
      // Not before every change is in, so the screen never opens behind one.
      edits.then(() => {
        clearTimeout(line);
        if (live) setOpened(NO_CHOICES);
      });
      return () => {
        live = false;
        clearTimeout(line);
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
      // A screen opened before the replan lands is ahead of what is playing: what it switched on is getting ready.
      planned: run.lineup,
      hidden: hiddenReasons(run.days),
      nowMs: BigInt(Date.now()),
      boundaryMs: run.boundaryMs,
      canCopy: run.edit !== undefined,
    }),
    // `editing`: the list is drawn afresh after the builder, over the lineup as it is now.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [run, opened, editing, redrawn],
  );

  const onSave = useCallback(
    (choices: ViewerChoices, change: ChannelEdit) => {
      latest.current = choices;
      changed.current = true;
      changes++;
      // A change made while a Watch waits for its plan takes that close's place.
      supersedeClose();
      clearFailed();
      if (change.kind === "switchOn") switchedOnOf(run).add(change.id.value);
      const save = run.edit;
      if (save === undefined) {
        savedChange.current = true;
        writer.current?.save(choices);
        apply.current();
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
          if (mine !== edits) return;
          // Also after a failed one: it outdated the plan of what was saved before it.
          if (savedChange.current || household.current !== undefined)
            apply.current();
          if (!behind.current) return;
          behind.current = false;
          setRedrawn((n) => n + 1);
        });
      edits = mine;
    },
    [run, clearFailed, supersedeClose],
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

  // Fire applies a change as it is made: planned behind the screen, which takes it when it lands.
  const applyNow = useCallback(() => {
    if (onReplanning === undefined || closed.current || !mounted.current)
      return;
    const at = changes;
    const next = planAgain(false).then((planned) => {
      if (at !== changes) throw new StepsCancelled();
      return planned;
    });
    const mine: NonNullable<typeof applied.current> = { at, next };
    applied.current = mine;
    next.then(
      (planned) => {
        mine.landed = planned;
      },
      () => {
        // Nothing landed: Back plans it again.
        if (applied.current === mine) applied.current = null;
      },
    );
    onReplanning(next, switchedOnOf(run));
  }, [run, onReplanning, planAgain]);
  // A change stored after the lineup was swapped must plan over the new one.
  const apply = useRef(applyNow);
  apply.current = applyNow;
  // The lineup under the screen has taken the latest change: nothing is left for Back to plan.
  useEffect(() => {
    const done = applied.current;
    if (done === null || done.landed !== run || done.at !== changes) return;
    applied.current = null;
    changed.current = false;
    savedChange.current = false;
    household.current = undefined;
  }, [run]);

  const onReset = useCallback(() => {
    // Fire's reset clears the message.
    clearFailed();
    changes++;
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
    const from = copiedFrom.current;
    copiedFrom.current = "reset";
    setChoosing(true);
    // A reset is no switch-on of the viewer's own. A new set: a replan still out keeps the one it was given.
    switchedOnOver.set(run, new Set());
    onReplanning?.(done, switchedOnOf(run));
    done.then(
      () => {
        if (resetting.current !== done) return;
        resetting.current = null;
        // Fire stays on the list. The lineup under the screen has taken the new plan (`onReplanning`), so the list is
        // drawn again with nothing left to plan on Back.
        changed.current = false;
        savedChange.current = false;
        household.current = undefined;
        switched.delete(run);
        latest.current = NO_CHOICES;
        setOpened(NO_CHOICES);
        setChoosing(false);
        setRedrawn((n) => n + 1);
      },
      (error: unknown) => {
        if (resetting.current !== done || isStepsCancelled(error)) return;
        resetting.current = null;
        // No new list: a later redraw reopens where it would have before the reset.
        copiedFrom.current = from;
        setChoosing(false);
        // A failed save has already put its own line up. A reset of the stored lineup rejects when it cannot be stored.
        setFailed((was) => was ?? (run.edit === undefined ? "replan" : "save"));
      },
    );
  }, [run, onReplanning, clearFailed, planAgain]);

  const onChoosingFocus = useCallback((focus: string) => {
    copiedFrom.current = focus;
  }, []);

  const onHousehold = useCallback(
    (on: boolean) => {
      household.current = on;
      switched.set(run, on);
      changed.current = true;
      changes++;
      supersedeClose();
      clearFailed();
      apply.current();
    },
    [run, clearFailed, supersedeClose],
  );

  const onWatch = useCallback((channelId: string) => {
    watchId.current = channelId;
  }, []);

  const onClose = useCallback(() => {
    wantedCopy.current++;
    const id = watchId.current;
    // Back while a reset plans: the replan is already on its way to the live screen.
    if (resetting.current !== null) {
      wantedClose.current++;
      resetting.current = null;
      onDone(run, null);
      return;
    }
    // Fire's Back takes the line down first; the next one closes.
    // Not over the builder, whose save closes through here.
    if (failed === "replan" && editing === null) {
      setFailed(null);
      return;
    }
    // From here the screen closes: a replan an earlier close still waits for is no longer to hand back.
    const closing = ++wantedClose.current;
    // A screen opened before an earlier close's replan landed is ahead of what is playing, so a Watch from it plans
    // again: the number is then the stored lineup's (#759).
    const ahead = id !== null && saved.has(run);
    closed.current = true;
    if (!changed.current && !ahead) {
      onDone(run, id === null ? null : numberOfChannel(run, id));
      return;
    }
    // The latest change's replan, if it has one, is already on its way to the live screen.
    const under =
      applied.current?.at === changes ? applied.current.next : undefined;
    const next = under ?? planAgain(false);
    if (under === undefined) onReplanning?.(next, switchedOnOf(run));
    if (id === null) {
      onDone(run, null);
      return;
    }
    // A replan a later close superseded is that close's to hand back.
    next.then(
      (planned) => {
        if (closing !== wantedClose.current) return;
        onDone(planned, numberOfChannel(planned, id));
      },
      (error: unknown) => {
        if (closing !== wantedClose.current || isStepsCancelled(error)) return;
        // The changes are stored, so "Nothing was changed" would be untrue: close, as Fire does after a change. Fire tunes the
        // channel; the old lineup can only tune one it already has on, else the picture stays as it is.
        if (savedChange.current || ahead) {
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
        closed.current = false;
        setFailed("replan");
      },
    );
  }, [run, onDone, onReplanning, failed, planAgain, editing]);

  const onCopy = useCallback(
    (id: string) => {
      clearFailed();
      supersedeClose();
      copiedFrom.current = id;
      // Not before every change is in, so the free number is free.
      awaitBuilder(Promise.all([copyRandom(), edits]), ([random]) => {
        const lineup = lineupNow(run);
        const copy = draftCopy(lineup, channelId(id), random);
        if (copy === null) throw new Error("The channel cannot be copied");
        setCopyProblem(null);
        setEditing({
          newId: copy.newId,
          origin: copy.origin,
          from: copy.from,
          draft: namedDraft(copy.draft, library),
        });
      });
    },
    [run, library, clearFailed, supersedeClose, awaitBuilder],
  );

  // One stored change of the name step, after every earlier one: `done` once it is in, else why not on the step.
  const store = useCallback(
    (edit: LineupEdit, draft: ChannelDraft, done: () => void) => {
      const save = run.edit;
      if (save === undefined) return;
      saving.current = true;
      changes++;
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
        // It outdated the plan of what was saved before it.
        if (savedChange.current || household.current !== undefined)
          apply.current();
      };
      stored.then(
        (outcome) => {
          if (outcome.kind !== "saved") {
            // The store's refusal is worded as the builder's own (Fire `messageOf`); anything else did not save.
            const why =
              outcome.kind === "refused"
                ? buildRefusalOf(outcome.refusal, draft.tier)
                : null;
            failed(
              why === null
                ? "Couldn't save the channel. Try again."
                : refusalLine(why, draft, lineupNow(run)),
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

  const onEdit = useCallback(
    (id: string) => {
      clearFailed();
      supersedeClose();
      copiedFrom.current = id;
      // Not before every change is in.
      awaitBuilder(edits, () => {
        const target = channelId(id);
        const draft = draftEdit(lineupNow(run), target, library);
        if (draft === null) {
          setFailed("open");
          return;
        }
        setCopyProblem(null);
        setEditing({ id: target, draft });
      });
    },
    [run, library, clearFailed, supersedeClose, awaitBuilder],
  );

  // A save or a delete of the channel being edited: the list comes back once it is stored.
  const storeEdit = useCallback(
    (plan: BuildPlan, draft: ChannelDraft, focus?: string) => {
      if (editing === null || saving.current) return;
      if (plan.kind === "refused") {
        setCopyProblem(refusalLine(plan.reason, draft, lineupNow(run)));
        return;
      }
      store(plan.edit, draft, () => {
        if (focus !== undefined) copiedFrom.current = focus;
        saving.current = false;
        setEditing(null);
        apply.current();
      });
    },
    [editing, run, store],
  );

  const onNew = useCallback(() => {
    clearFailed();
    supersedeClose();
    // Back returns to New channel (Fire).
    copiedFrom.current = NEW_FOCUS;
    // Not before every change is in, so the free number is free.
    awaitBuilder(Promise.all([copyRandom(), edits]), ([random]) => {
      const lineup = lineupNow(run);
      setCopyProblem(null);
      setEditing({
        newId: random.newId,
        draft: newDraft(lineup, random.seed),
      });
    });
  }, [run, clearFailed, supersedeClose, awaitBuilder]);

  // Save and watch.
  const storeNew = useCallback(
    (plan: BuildPlan, draft: ChannelDraft) => {
      if (editing === null || saving.current) return;
      if (plan.kind === "refused") {
        setCopyProblem(refusalLine(plan.reason, draft, lineupNow(run)));
        return;
      }
      store(plan.edit, draft, () => {
        watchId.current = plan.id.value;
        onClose();
      });
    },
    [editing, run, store, onClose],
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
        const plan = reshufflePlan(lineupNow(run), editing.id, seed);
        if (plan.kind === "refused") {
          failed(refusalLine(plan.reason, editing.draft));
          return;
        }
        store(plan.edit, editing.draft, () => {
          saving.current = false;
          setCopyProblem("Saved");
          apply.current();
        });
      },
      () => failed("Couldn't save the channel. Try again."),
    );
  }, [editing, run, store]);

  // The app left the screen (Fire `CloseGuideOnPause`): closed as with Back, whatever is open in it. A save still out
  // is planned for with the rest.
  const { leaveRef } = props;
  useEffect(() => {
    if (leaveRef === undefined) return undefined;
    leaveRef.current = () => {
      if (saving.current) changed.current = true;
      // Back would only take a failed plan's line down.
      if (failed === "replan" && editing === null) onDone(run, null);
      else onClose();
    };
    return () => {
      leaveRef.current = null;
    };
  }, [leaveRef, failed, editing, run, onDone, onClose]);

  // Not while it saves: the copy would then be made and tuned after the viewer had backed out of it.
  const onLeaveCopy = useCallback(() => {
    if (saving.current) return;
    setEditing(null);
  }, []);

  // A builder page over the guide has the picture to itself.
  useCoverPictureLabel(props.about !== undefined && editing !== null);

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
          {behindEdits ? NOT_READY : "Loading channels..."}
        </Text>
      </View>
    );
  }
  if (editing !== null) {
    const lineup = () => lineupNow(run);
    return (
      <View style={styles.screen}>
        {/* The chassis all round the picture: over the guide, which stays drawn behind, and over the live page. */}
        <View
          style={[
            styles.cover,
            {
              width: pictureLeft,
              backgroundColor: SET_COLORS[theme].chassis,
            },
          ]}
        />
        <PictureSurround color={SET_COLORS[theme].chassis} />
        <SetLookContext.Provider value={theme}>
          <GuideColorsOverride colors={BUILDER_COLORS[theme]}>
            {"id" in editing ? (
              <EditChannelScreen
                draft={editing.draft}
                library={library}
                preview={{ lineup, editing: editing.id }}
                numbers={(tier) => freeNumbers(lineup(), tier, editing.id)}
                message={copyProblem}
                onSave={(draft) =>
                  storeEdit(savePlan(lineup(), editing.id, draft), draft)
                }
                onReshuffle={onReshuffle}
                onDelete={() =>
                  storeEdit(
                    deletePlan(lineup(), editing.id),
                    editing.draft,
                    focusAfterDelete(rowsOf(lineup(), ctx), editing.id.value),
                  )
                }
                onBack={onLeaveCopy}
              />
            ) : (
              <NewChannelScreen
                draft={editing.draft}
                copy={editing.origin !== undefined}
                keptFrom={editing.from}
                library={library}
                preview={{ lineup, editing: null, origin: editing.origin }}
                numbers={(tier) => freeNumbers(lineup(), tier)}
                message={copyProblem}
                onSave={(draft) =>
                  storeNew(
                    createPlan(lineup(), draft, editing.newId, editing.origin),
                    draft,
                  )
                }
                onBack={onLeaveCopy}
              />
            )}
          </GuideColorsOverride>
        </SetLookContext.Provider>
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
        library={library}
        choices={opened}
        choosing={choosing}
        gettingReady={waiting}
        onMoved={dropBuilder}
        onChoosingFocus={onChoosingFocus}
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
              : failed === "notReady"
                ? NOT_READY
                : failed === "open"
                  ? OPEN_FAILED
                  : null
        }
        readOnly={
          failed === "unread"
            ? "Channels can't be changed on this TV until the app is updated."
            : failed === "slow"
              ? NOT_READY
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
// clear (#473), so an opaque fill here would cover the picture. The exception is a builder page, which paints the set's
// chassis round the picture. The loading line is the viewer's primary text. (The could-not-be-saved note is drawn by the
// screen, under its title.)
/** Fire's `setLook`: the builder pages' palette, with The set's ground, text and lines. */
const builderColors = (theme: GuideTheme): GuideColors => {
  const set = SET_COLORS[theme];
  return {
    ...GUIDE_COLORS[theme],
    page: set.chassis,
    card: set.panel,
    textPrimary: set.textPrimary,
    textSecondary: set.textSecondary,
    line: set.seam,
  };
};
const BUILDER_COLORS = {
  dark: builderColors("dark"),
  light: builderColors("light"),
};

const stylesFor = (c: GuideColors, dp: (n: number) => number) =>
  StyleSheet.create({
    screen: { flex: 1 },
    cover: {
      position: "absolute",
      left: 0,
      top: 0,
      bottom: 0,
    },
    text: { color: c.textPrimary, fontSize: dp(16) },
  });
