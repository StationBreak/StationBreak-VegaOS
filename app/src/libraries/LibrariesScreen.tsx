import React, { useEffect, useReducer, useRef, useState } from "react";
import {
  BackHandler,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { Text } from "../layout/Text";
import { guideText } from "../layout/typography";
import type {
  Library,
  MediaServerError,
  ServerResult,
} from "@stationbreak/core";
import { errorText } from "../session/errorText";
import { useScreenPadding } from "../layout/ScreenFitContext";
import type { GuideColors } from "../layout/guideTheme";
import { useThemedStyles } from "../layout/useThemedStyles";
import { MAX_CHOSEN_LIBRARIES } from "../limits";
import { StanCorner } from "../stan/StanHost";
import { librariesCue } from "../stan/stanCues";
import { useJustArrived } from "../stan/useJustArrived";
import { stepMarker } from "../layout/stepMarker";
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
import { sameIds } from "./librarySelection";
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
  noLibraries: (server: string) =>
    `This server has no libraries StationBreak can use. Add a movie or TV library in ${server}, then choose Retry.`,
} as const;

/** A listing error that means the stored session is no good any more (the Fire app's `sessions.onServerError`). */
function sessionLost(error: MediaServerError): boolean {
  return error.kind === "SessionExpired" || error.kind === "ServerMismatch";
}

export interface LibrariesScreenProps {
  /** Asks the server for the libraries the signed-in user can pick from. */
  readonly list: () => Promise<ServerResult<readonly Library[]>>;
  /** Stores the choice; false when it could not be stored. Never called with an empty choice. */
  readonly save: (ids: ReadonlySet<string>) => Promise<boolean>;
  /** The server's name, for the "no libraries" line. */
  readonly serverName: string;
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
  /** The stored choice, when changing libraries after setup: ticked instead of the defaults. */
  readonly initial?: ReadonlySet<string> | null;
  /** The first-run flow: "Step 3 of 3" sits above the headline (Fire `showStep`). Not when changing libraries from Settings. */
  readonly showStep?: boolean;
}

export const LibrariesScreen = ({
  list,
  save,
  serverName,
  readCollections,
  onFinished,
  onSessionLost,
  onBack,
  initial,
  showStep,
}: LibrariesScreenProps) => {
  const pad = useScreenPadding();
  const styles = useThemedStyles(stylesFor);
  const [state, dispatch] = useReducer(pickerReduce, PICKER_START);
  const mounted = useRef(true);
  const stateRef = useRef<PickerState>(state);
  stateRef.current = state;
  // Bumped by Retry: each listing is one attempt, and a late answer from an older one is dropped.
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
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
            initial,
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
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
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
    // The stored choice, unchanged (changing libraries after setup): nothing to write, so a failing store cannot hold Continue back.
    if (initial != null && sameIds(initial, ids)) {
      onFinished(ids, collections);
      return;
    }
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
  const arrived = useJustArrived(phase === "Choosing");
  return (
    <View style={styles.root}>
      <ScrollView style={styles.screen} contentContainerStyle={pad}>
        <Text style={styles.title}>StationBreak</Text>
        {showStep === true && <Text style={styles.step}>{stepMarker(3)}</Text>}
        <Text style={styles.heading}>{LIBRARIES_TEXT.headline}</Text>
        <Text style={styles.text}>{LIBRARIES_TEXT.subtitle}</Text>
        {phase === "Loading" && (
          <Text style={styles.text} aria-live="polite">
            {LIBRARIES_TEXT.loading}
          </Text>
        )}
        {phase === "LoadFailed" && state.error !== null && (
          <Text style={styles.error} aria-live="polite">
            {errorText(state.error)}
          </Text>
        )}
        {phase === "NoLibraries" && (
          <Text style={styles.error} aria-live="polite">
            {LIBRARIES_TEXT.noLibraries(serverName)}
          </Text>
        )}
        {editable &&
          state.libraries.map((library, index) => (
            <Row
              key={library.id}
              name={library.name}
              kind={kindLine(library)}
              checked={state.selected.has(library.id)}
              preferred={index === 0}
              onPress={() => dispatch({ kind: "Toggle", id: library.id })}
            />
          ))}
        {editable && (
          <CollectionsRow
            on={state.collections}
            tomorrow={collectionsTomorrow(state)}
            onPress={() => dispatch({ kind: "ToggleCollections" })}
          />
        )}
        {phase === "SaveFailed" && (
          <Text style={styles.error} aria-live="polite">
            {LIBRARIES_TEXT.saveFailed}
          </Text>
        )}
        {tooManyTicked(state) && (
          <Text style={styles.text} aria-live="polite">
            {LIBRARIES_TEXT.tooMany(MAX_CHOSEN_LIBRARIES)}
          </Text>
        )}
        {editable && state.selected.size === 0 && (
          <Text style={styles.text} aria-live="polite">
            {LIBRARIES_TEXT.noneTicked}
          </Text>
        )}
        <View style={styles.buttons}>
          {(phase === "LoadFailed" || phase === "NoLibraries") && (
            <Button
              label={LIBRARIES_TEXT.retry}
              hint="Asks the server for your libraries again"
              onPress={retry}
            />
          )}
          {(editable || phase === "Saving") && (
            <>
              <Text style={styles.text}>{LIBRARIES_TEXT.next}</Text>
              <Button
                label={LIBRARIES_TEXT.continue}
                hint="Stores your choice and builds your channels"
                onPress={finish}
                disabled={!canFinish(state)}
              />
            </>
          )}
        </View>
      </ScrollView>
      <StanCorner cue={librariesCue(phase, arrived)} />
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
  const styles = useThemedStyles(stylesFor);
  const [focused, setFocused] = useState(false);
  return (
    <Pressable
      role="checkbox"
      aria-label={
        props.kind === null ? props.name : `${props.name}, ${props.kind}`
      }
      aria-checked={props.checked}
      accessibilityHint="Selects or clears this library"
      onPress={props.onPress}
      hasTVPreferredFocus={props.preferred}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={[styles.row, focused && styles.focused]}
    >
      <TickBox ticked={props.checked} />
      <View style={styles.rowTexts}>
        <Text style={styles.rowText}>{props.name}</Text>
        {props.kind !== null && (
          <Text style={styles.rowKind}>{props.kind}</Text>
        )}
      </View>
    </Pressable>
  );
};

const Button = (props: {
  label: string;
  hint: string;
  onPress: () => void;
  disabled?: boolean;
}) => {
  const styles = useThemedStyles(stylesFor);
  const [focused, setFocused] = useState(false);
  return (
    <Pressable
      role="button"
      aria-label={props.label}
      accessibilityHint={props.hint}
      aria-disabled={props.disabled === true}
      onPress={() => {
        if (props.disabled !== true) props.onPress();
      }}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={[styles.button, focused && styles.focused]}
    >
      <Text style={styles.buttonText}>{props.label}</Text>
    </Pressable>
  );
};

const stylesFor = (c: GuideColors) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: c.page },
    root: { flex: 1 },
    title: { color: c.textPrimary, fontSize: 40, ...guideText("bold") },
    heading: { color: c.textPrimary, fontSize: 32, marginTop: 8 },
    text: {
      color: c.textSecondary,
      fontSize: 24,
      marginVertical: 12,
      maxWidth: 900,
    },
    error: { color: c.error, fontSize: 24, marginVertical: 12, maxWidth: 900 },
    step: { color: c.textSecondary, fontSize: 20, marginTop: 8 },
    row: {
      flexDirection: "row",
      alignItems: "center",
      minHeight: 72,
      paddingVertical: 10,
      paddingHorizontal: 16,
      marginBottom: 8,
      maxWidth: 900,
      backgroundColor: c.card,
      borderWidth: 3,
      borderColor: "transparent",
    },
    rowTexts: { marginLeft: 20, flexShrink: 1 },
    rowText: { color: c.textPrimary, fontSize: 26 },
    rowKind: { color: c.textSecondary, fontSize: 20, marginTop: 2 },
    buttons: { flexDirection: "column", alignItems: "flex-start" },
    button: {
      paddingVertical: 12,
      paddingHorizontal: 28,
      marginBottom: 16,
      backgroundColor: c.card,
      borderWidth: 3,
      borderColor: "transparent",
    },
    buttonText: { color: c.textPrimary, fontSize: 26 },
    // A ring marks the focus, not only a colour.
    focused: { borderColor: c.focusFill, backgroundColor: c.page },
  });
