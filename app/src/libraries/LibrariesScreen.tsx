import React, { useEffect, useReducer, useRef, useState } from "react";
import { addBackListener } from "../stan/openingGate";
import { useWindowDimensions, View } from "react-native";
import { dpFor } from "../layout/designScale";
import type {
  Library,
  MediaServerError,
  ServerResult,
} from "@stationbreak/core";
import { StatusLine } from "../setup/ProgressSpinner";
import { copyFor } from "../setup/errorCopy";
import {
  BodyText,
  DetailText,
  ProblemLine,
  SetupButton,
  SetupRow,
  StepHeadline,
  useSetupLayout,
} from "../setup/SetupFrame";
import { SetupSlate } from "../setup/SetupSlate";
import { PRODUCT_NAME } from "../setup/setupText";
import { sessionLost } from "../session/errorText";
import { MAX_CHOSEN_LIBRARIES } from "../limits";
import { librariesCue } from "../stan/stanCues";
import { useJustArrived } from "../stan/useJustArrived";
import { CollectionsRow } from "./CollectionsRow";
import { COLLECTIONS_DEFAULT, type CollectionsStart } from "./collectionsSetup";
import {
  canFinish,
  collectionsChange,
  collectionsTomorrow,
  kindLine,
  PICKER_START,
  pickerReduce,
  tooManyTicked,
  type PickerState,
} from "./libraryPicker";
import { TickBox } from "./TickBox";

// The library picker (the Fire app's `LibrariesScreen`, `LibrariesViewModel`): the server's libraries as a checklist, every one
// ticked except home videos, Continue stores the choice. Behaviour and structure only: the words are Fire's
// (`libraries_*` in `feature/onboarding/src/main/res/values/strings.xml`), the rows are Fire's: a drawn checkbox, the name, and the kind under it.
// Names and ticks only are shown; nothing of this screen is logged.

export const LIBRARIES_TEXT = {
  headline: "Choose your libraries",
  subtitle: "StationBreak will only use the libraries you choose.",
  loading: "Loading your libraries…",
  continue: "Continue",
  noneTicked: "Choose at least one library to continue.",
  // DRAFT: no Fire equivalent (Fire does not cap what it lists).
  tooMany: (max: number) => `Choose no more than ${max} libraries to continue.`,
  next: "Next, StationBreak builds your channels. This can take a few minutes.",
  saveFailed:
    "Couldn’t save your choice on this TV. Choose Continue to try again.",
  retry: "Retry",
  // Fire names the product here, not the server (`libraries_none_message` with `server_product_name`).
  noLibraries: `This server has no libraries StationBreak can use. Add a movie or TV library in ${PRODUCT_NAME}, then choose Retry.`,
  noLibrariesDetails: "No usable libraries",
  saveFailedDetails: "Settings not saved",
} as const;

export interface LibrariesScreenProps {
  /** Asks the server for the libraries the signed-in user can pick from. */
  readonly list: () => Promise<ServerResult<readonly Library[]>>;
  /** Stores the choice; false when it could not be stored. Never called with an empty choice. */
  readonly save: (ids: ReadonlySet<string>) => Promise<boolean>;
  /** Where the "Use my collections" switch starts (the account's stored setting). Never rejects. */
  readonly readCollections: () => Promise<CollectionsStart>;
  /**
   * The choice is stored: go on to build the lineup from it. `collections` is the switch's new value when the viewer changed it,
   * which the build applies (from the next day on a lineup that is already finalised); undefined when it was left alone.
   */
  readonly onFinished: (
    ids: ReadonlySet<string>,
    collections: boolean | undefined,
  ) => void;
  /** The listing says the session is no good any more: the caller signs out and says why. */
  readonly onSessionLost: (error: MediaServerError) => void;
  /** Back (not while the choice is being stored). */
  readonly onBack: () => void;
  /** "Step 3 of 3" above the headline: only in a flow started at Welcome. */
  readonly showStep: boolean;
  /**
   * The list as the viewer left it, held by the caller across Back and Continue (Fire keeps its ViewModel there): written
   * once the list shows, and opened on in place of a new listing.
   */
  readonly kept?: { current: PickerState | null };
}

export const LibrariesScreen = ({
  list,
  save,
  readCollections,
  onFinished,
  onSessionLost,
  onBack,
  showStep,
  kept,
}: LibrariesScreenProps) => {
  const layout = useSetupLayout();
  const [restored] = useState(() => kept?.current ?? null);
  const [state, dispatch] = useReducer(pickerReduce, restored ?? PICKER_START);
  const mounted = useRef(true);
  const stateRef = useRef<PickerState>(state);
  stateRef.current = state;
  useEffect(() => {
    if (kept && (state.phase === "Choosing" || state.phase === "SaveFailed")) {
      kept.current = state;
    }
  }, [kept, state]);
  // Bumped by Retry: each listing is one attempt, and a late answer from an older one is dropped.
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (restored !== null && attempt === 0) return undefined;
    let current = true;
    list().then(
      async (result) => {
        if (!current || !mounted.current) return;
        if (result.kind === "ok") {
          const collections = await readCollections().catch(
            () => COLLECTIONS_DEFAULT,
          );
          if (!current || !mounted.current) return;
          dispatch({
            kind: "Listed",
            libraries: result.value,
            collections,
          });
        } else if (sessionLost(result.error)) {
          onSessionLost(result.error);
        } else {
          dispatch({ kind: "ListFailed", error: result.error });
        }
      },
      () => {
        if (current && mounted.current) {
          dispatch({
            kind: "ListFailed",
            error: { kind: "Unknown", causes: [] },
          });
        }
      },
    );
    return () => {
      current = false;
    };
    // One listing per attempt. `list` and the callbacks are captured from the render that ran this effect; the App's own are
    // stable in what they read (the held session), so an older capture is never stale.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);

  // Back is not a way out of a choice that is being stored.
  useEffect(() => {
    const sub = addBackListener(() => {
      if (stateRef.current.phase !== "Saving") onBack();
      return true;
    });
    return () => sub.remove();
  }, [onBack]);

  const finish = () => {
    const now = stateRef.current;
    if (!canFinish(now)) return;
    const ids = now.selected;
    const collections = collectionsChange(now);
    dispatch({ kind: "Done" });
    save(ids).then(
      (stored) => {
        if (!mounted.current) return;
        if (stored) onFinished(ids, collections);
        else dispatch({ kind: "SaveFailed" });
      },
      () => {
        if (mounted.current) dispatch({ kind: "SaveFailed" });
      },
    );
  };

  const retry = () => {
    dispatch({ kind: "Retry" });
    setAttempt((n) => n + 1);
  };

  const { phase } = state;
  const editable = phase === "Choosing" || phase === "SaveFailed";
  // The checklist stays up while the choice is stored, presses ignored (Fire `Content`).
  const checklist = editable || phase === "Saving";
  // A failed save gives Continue the focus, and it keeps it through the next try: a new key takes it once.
  const failed = useRef(false);
  failed.current ||= phase === "SaveFailed";
  const arrived = useJustArrived(phase === "Choosing", restored !== null);
  return (
    <SetupSlate
      stage="corner"
      cue={librariesCue(phase, arrived)}
      pinned={
        <StepHeadline
          headline={LIBRARIES_TEXT.headline}
          step={showStep ? 3 : null}
        />
      }
      // Continue and what stands in its way are on screen however long the list is (Fire `Footer`).
      footer={
        checklist && (
          <View style={layout.panel}>
            {phase === "SaveFailed" && (
              <Problem
                message={LIBRARIES_TEXT.saveFailed}
                details={LIBRARIES_TEXT.saveFailedDetails}
              />
            )}
            {tooManyTicked(state) && (
              <BodyText>
                {LIBRARIES_TEXT.tooMany(MAX_CHOSEN_LIBRARIES)}
              </BodyText>
            )}
            {editable && state.selected.size === 0 && (
              <ProblemLine message={LIBRARIES_TEXT.noneTicked} />
            )}
            <SetupButton
              // Fire `FocusFollowsPhase`.
              key={failed.current ? "continue-again" : "continue"}
              label={LIBRARIES_TEXT.continue}
              hint="Stores your choice and builds your channels"
              onPress={finish}
              // Not greyed while saving, as Fire's: `finish` ignores the press.
              disabled={phase !== "Saving" && !canFinish(state)}
              emphasis
              preferred={failed.current}
              testID="libraries-continue"
            />
          </View>
        )
      }
    >
      <BodyText muted>{LIBRARIES_TEXT.subtitle}</BodyText>
      {phase === "Loading" && <StatusLine text={LIBRARIES_TEXT.loading} />}
      {phase === "LoadFailed" && state.error !== null && (
        <Problem
          message={copyFor(state.error).message}
          details={copyFor(state.error).details}
          onRetry={retry}
        />
      )}
      {phase === "NoLibraries" && (
        <Problem
          message={LIBRARIES_TEXT.noLibraries}
          details={LIBRARIES_TEXT.noLibrariesDetails}
          onRetry={retry}
        />
      )}
      {checklist && (
        <View style={layout.list}>
          {state.libraries.map((library, index) => (
            <Row
              key={library.id}
              name={library.name}
              kind={kindLine(library)}
              checked={state.selected.has(library.id)}
              preferred={index === 0}
              onPress={() => dispatch({ kind: "Toggle", id: library.id })}
            />
          ))}
        </View>
      )}
      {checklist && (
        <CollectionsRow
          on={state.collections}
          tomorrow={collectionsTomorrow(state)}
          onPress={() => dispatch({ kind: "ToggleCollections" })}
        />
      )}
      {/* Under the switch and not pinned as Fire's: pinned too, it leaves the list no room on this slate. */}
      {checklist && <BodyText muted>{LIBRARIES_TEXT.next}</BodyText>}
    </SetupSlate>
  );
};

/** An error with its details line; Retry (focused) when it can be asked again (Fire `Problem`). */
const Problem = (props: {
  readonly message: string;
  readonly details: string;
  readonly onRetry?: () => void;
}) => {
  const layout = useSetupLayout();
  return (
    <View style={layout.panel}>
      <ProblemLine message={props.message} details={props.details} />
      {props.onRetry !== undefined && (
        <SetupButton
          label={LIBRARIES_TEXT.retry}
          hint="Asks the server for your libraries again"
          onPress={props.onRetry}
          preferred
          testID="libraries-retry"
        />
      )}
    </View>
  );
};

const Row = (props: {
  name: string;
  kind: string | null;
  checked: boolean;
  preferred: boolean;
  onPress: () => void;
}) => {
  const layout = useSetupLayout();
  const { width } = useWindowDimensions();
  return (
    <SetupRow
      role="checkbox"
      label={props.kind === null ? props.name : `${props.name}, ${props.kind}`}
      checked={props.checked}
      hint="Selects or clears this library"
      onPress={props.onPress}
      preferred={props.preferred}
    >
      <TickBox ticked={props.checked} dp={dpFor(width)} />
      <View style={layout.rowTexts}>
        <BodyText>{props.name}</BodyText>
        {props.kind !== null && <DetailText>{props.kind}</DetailText>}
      </View>
    </SetupRow>
  );
};
