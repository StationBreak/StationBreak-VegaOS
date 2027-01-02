// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React, { useContext, useState } from "react";
import {
  Pressable,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  View,
  type TextStyle,
} from "react-native";
import { Path, Svg } from "@amazon-devices/react-native-svg";
import { trace } from "../debugTrace";
import { useGuideColors } from "../layout/GuideThemeContext";
import {
  withAlpha,
  type GuideColors,
  type GuideTheme,
} from "../layout/guideTheme";
import { SET_COLORS, SET_FOCUS, SET_RADIUS } from "../layout/setTheme";
import { setFontFor } from "../layout/setType";
import { Text } from "../layout/Text";
import { dpFor } from "../layout/designScale";
import { useScaledStyles } from "../layout/useScaledStyles";
import { useSetupType } from "../layout/useSetupType";
import { stepMarker } from "./setupText";

// The parts the setup screens share (the Fire app's `SetupColumn`, `StepHeadline`, `TvTextField`, `ServerButton`).
// The controls have two looks: The Set's under `SetLookContext` (every setup screen provides night), else the older one, which the
// channel builder's screens still use.

// A fixed on-screen label as a trace word ("Sign in" -> "sign-in"). Only the screen's own labels pass through it.
const slug = (label: string) =>
  label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 34);

const GAP = 24;
/** Fire's `HINT_ALPHA`. */
const HINT_ALPHA = 0.9;

/**
 * The Set's appearance where the controls draw Fire's `SetFocusStyle` and faces, null for the older look. The setup slate is night in
 * either appearance; a screen that follows the viewer provides their own.
 */
export const SetLookContext = React.createContext<GuideTheme | null>(null);

const useSetupStyles = () => {
  const look = useContext(SetLookContext);
  return useScaledStyles(look === null ? guideStylesFor : SET_STYLES_FOR[look]);
};

/** True under a dialog: the screen is still drawn, but the remote and a screen reader reach none of it. */
export const CoveredContext = React.createContext(false);

/** The gaps the setup screens share: a panel's stack, a row of buttons, a tight stack, a list of rows and a row's two lines, in the window's scale. */
export const useSetupLayout = () => {
  const s = useSetupStyles();
  return {
    panel: s.panel,
    buttonRow: s.buttonRow,
    tight: s.headline,
    list: s.list,
    rowTexts: s.rowTexts,
  };
};

/** A screen's headline, a heading for a screen reader, with "Step n of 3" above it in the first-run flow. */
export const StepHeadline = ({
  headline,
  step,
}: {
  readonly headline: string;
  readonly step: number | null;
}) => {
  const styles = useSetupStyles();
  const type = useSetupType();
  return (
    <View
      role="heading"
      accessible
      aria-label={step === null ? headline : `${stepMarker(step)}, ${headline}`}
      style={styles.headline}
    >
      {step !== null && (
        <Text style={[styles.detail, type.detail]}>{stepMarker(step)}</Text>
      )}
      <Text style={[styles.headlineText, type.headline]}>{headline}</Text>
    </View>
  );
};

/** Reading text; `muted` for the help and body lines under a headline (Fire `onSurfaceVariant`), the plain colour for a result. */
export const BodyText = ({
  children,
  muted = false,
}: {
  readonly children: string;
  readonly muted?: boolean;
}) => {
  const styles = useSetupStyles();
  const type = useSetupType();
  return (
    <Text style={[styles.body, type.body, muted && styles.muted]}>
      {children}
    </Text>
  );
};

export const DetailText = ({ children }: { readonly children: string }) => {
  const styles = useSetupStyles();
  const type = useSetupType();
  return <Text style={[styles.detail, type.detail]}>{children}</Text>;
};

export const SetupButton = (props: {
  readonly label: string;
  readonly onPress: () => void;
  readonly hint?: string;
  /** What a screen reader says instead of a short label. */
  readonly spoken?: string;
  /** The choice that carries the weight: an outline at rest (Fire `emphasis`). */
  readonly emphasis?: boolean;
  /** Told to a screen reader as selected: the open one of a set of tabs. */
  readonly selected?: boolean;
  /** A short button, for a list that has to fit a fixed height (Fire `SourceTabs`). */
  readonly compact?: boolean;
  readonly preferred?: boolean;
  readonly disabled?: boolean;
  readonly testID?: string;
  /** What the log calls the button when its label names library content, which is never logged. */
  readonly logAs?: string;
  /** Told when the button takes the focus and when it leaves. */
  readonly onFocused?: (focused: boolean) => void;
}) => {
  const styles = useSetupStyles();
  const type = useSetupType();
  const [focused, setFocused] = useState(false);
  const covered = useContext(CoveredContext);
  return (
    <Pressable
      focusable={!covered}
      role="button"
      aria-label={props.spoken ?? props.label}
      accessibilityHint={props.hint}
      aria-selected={props.selected}
      aria-disabled={props.disabled === true}
      testID={props.testID}
      onPress={() => {
        if (props.disabled === true) return;
        trace("press", slug(props.logAs ?? props.label));
        props.onPress();
      }}
      hasTVPreferredFocus={props.preferred === true && !covered}
      onFocus={() => {
        setFocused(true);
        props.onFocused?.(true);
        trace("focus", slug(props.logAs ?? props.label));
      }}
      onBlur={() => {
        setFocused(false);
        props.onFocused?.(false);
      }}
      style={[
        styles.button,
        props.emphasis === true && styles.emphasis,
        focused && styles.buttonFocused,
        props.compact === true && styles.compact,
        props.compact === true &&
          (focused || props.emphasis === true) &&
          styles.compactHeavy,
        props.disabled === true && styles.disabled,
      ]}
    >
      <Text
        style={[
          styles.buttonText,
          type.body,
          focused && styles.buttonTextFocused,
        ]}
      >
        {props.label}
      </Text>
    </Pressable>
  );
};

/** The field of a setup screen (Fire `TvTextField`): Select opens the on-screen keyboard; a ring marks the focus. */
export const SetupField = (props: {
  readonly label: string;
  readonly hint: string;
  readonly value: string;
  readonly onChangeText: (text: string) => void;
  readonly onSubmit?: () => void;
  readonly secure?: boolean;
  readonly preferred?: boolean;
  readonly keyboardType?: "url" | "default";
  /** The keyboard's action key where it is not the kind's own: the password signs in, shown or hidden (Fire). */
  readonly returnKey?: "done";
  readonly editable?: boolean;
  readonly inputRef?: React.Ref<TextInput>;
  readonly testID?: string;
  /** What is wrong with the entry: said with the field's name (Fire `TvTextField` `error(it)`). */
  readonly error?: string;
}) => {
  const styles = useSetupStyles();
  const type = useSetupType();
  const colors = useGuideColors();
  const look = useContext(SetLookContext);
  const set = look === null ? null : SET_COLORS[look];
  const [focused, setFocused] = useState(false);
  const covered = useContext(CoveredContext);
  return (
    <TextInput
      focusable={!covered}
      ref={props.inputRef}
      testID={props.testID}
      aria-label={props.label}
      // TextInput has no error prop: the message leads the hint, which is read after the label.
      accessibilityHint={[
        props.error,
        "Select to type with the on-screen keyboard",
      ]
        .filter(Boolean)
        .join(" ")}
      value={props.value}
      onChangeText={props.onChangeText}
      onSubmitEditing={props.onSubmit}
      placeholder={props.hint}
      placeholderTextColor={
        set === null
          ? colors.textSecondary
          : withAlpha(set.textSecondary, HINT_ALPHA)
      }
      // The caret (Fire's amber cursor); Vega's `cursorColor` is Android Vega only.
      selectionColor={set?.focusAmber}
      editable={props.editable !== false}
      secureTextEntry={props.secure === true}
      keyboardType={props.keyboardType ?? "default"}
      returnKeyType={
        props.returnKey ?? (props.keyboardType === "url" ? "go" : "next")
      }
      autoCapitalize="none"
      autoCorrect={false}
      autoComplete="off"
      hasTVPreferredFocus={props.preferred === true && !covered}
      onFocus={() => {
        setFocused(true);
        trace("focus", `field-${slug(props.label)}`);
      }}
      onBlur={() => setFocused(false)}
      style={[styles.input, type.body, focused && styles.focused]}
    />
  );
};

/**
 * A row you toggle (Fire's `ClickableSurface` in the library picker and the collections row): the card colour, a thin edge, and the same
 * accent ring as a field when focused. It carries the role and the state itself; what is drawn inside is decoration.
 */
export const SetupRow = (props: {
  readonly role: "checkbox" | "switch";
  readonly label: string;
  readonly checked: boolean;
  readonly hint: string;
  readonly onPress: () => void;
  readonly preferred?: boolean;
  readonly testID?: string;
  readonly children: React.ReactNode;
}) => {
  const styles = useSetupStyles();
  const [focused, setFocused] = useState(false);
  return (
    <Pressable
      role={props.role}
      aria-label={props.label}
      aria-checked={props.checked}
      accessibilityHint={props.hint}
      testID={props.testID}
      onPress={props.onPress}
      hasTVPreferredFocus={props.preferred === true}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={[styles.row, focused && styles.rowFocused]}
    >
      {props.children}
    </Pressable>
  );
};

/** Fire's `ic_problem`: a filled circle with the exclamation mark cut out. */
const PROBLEM_BADGE =
  "M12,2C6.48,2 2,6.48 2,12s4.48,10 10,10 10,-4.48 10,-10S17.52,2 12,2zM13,17h-2v-2h2v2zM13,13h-2L11,7h2v6z";

/** Fire's problem icon: colour is never the only signal of an error. */
export const ProblemIcon = () => {
  const { width } = useWindowDimensions();
  const look = useContext(SetLookContext);
  const size = dpFor(width)(32);
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" aria-label="Problem">
      <Path
        d={PROBLEM_BADGE}
        fill={SET_COLORS[look ?? "dark"].coralPilot}
        fillRule="evenodd"
      />
    </Svg>
  );
};

/** An error or a notice: the icon, the sentence, and (smaller) the details line. A polite live region. */
export const ProblemLine = (props: {
  readonly message: string;
  readonly details?: string;
  readonly testID?: string;
}) => {
  const styles = useSetupStyles();
  const type = useSetupType();
  return (
    <View style={styles.problem} aria-live="polite" testID={props.testID}>
      <ProblemIcon />
      <View style={styles.problemText}>
        <Text style={[styles.body, type.body]}>{props.message}</Text>
        {props.details !== undefined && (
          <Text style={[styles.detail, type.detail]}>{props.details}</Text>
        )}
      </View>
    </View>
  );
};

/** "Not encrypted (http)": shown wherever the viewer has accepted an unencrypted connection (Fire `NotEncryptedNotice`). */
export const NotEncryptedNotice = ({ text }: { readonly text: string }) => {
  const styles = useSetupStyles();
  const type = useSetupType();
  return (
    <View style={styles.problem} testID="not-encrypted">
      <ProblemIcon />
      <Text style={[styles.errorDetail, type.detail]}>{text}</Text>
    </View>
  );
};

/** What differs between the two looks. */
interface Paint {
  readonly text: string;
  readonly muted: string;
  readonly error: string;
  /** The fill and resting edge of a button, a field and a row. */
  readonly control: string;
  readonly line: string;
  readonly radius: number;
  readonly focusLine: string;
  readonly focusFill: string;
  readonly focusText: string;
  /** The width of a focused field's ring, dp. */
  readonly ring: number;
  readonly heading: TextStyle;
  readonly reading: TextStyle;
}

const sheet = (p: Paint, dp: (n: number) => number) => {
  const ring = {
    borderWidth: dp(p.ring),
    borderColor: p.focusLine,
    paddingVertical: dp(9 - p.ring),
    paddingHorizontal: dp(17 - p.ring),
  };
  return StyleSheet.create({
    headline: { gap: dp(4) },
    panel: { gap: dp(GAP) },
    list: { gap: dp(12) },
    rowTexts: { flexShrink: 1, gap: dp(2) },
    buttonRow: { flexDirection: "row", gap: dp(GAP) },
    headlineText: { ...p.heading, color: p.text },
    detail: { ...p.reading, color: p.muted },
    errorDetail: { ...p.reading, color: p.error },
    body: { ...p.reading, color: p.text },
    muted: { color: p.muted },
    problem: { flexDirection: "row", alignItems: "flex-start", gap: dp(12) },
    problemText: { flex: 1, gap: dp(8) },
    input: {
      ...p.reading,
      color: p.text,
      minHeight: dp(56),
      paddingVertical: dp(8),
      paddingHorizontal: dp(16),
      backgroundColor: p.control,
      borderRadius: dp(p.radius),
      borderWidth: dp(1),
      borderColor: p.line,
    },
    // Fire's `FocusStyle`: a resting edge (a thin line; the screen's main button a heavier cream one), and a focused button fills with
    // the accent. The padding takes up what a heavier border adds, so nothing moves when the edge changes.
    button: {
      alignSelf: "flex-start",
      paddingVertical: dp(13),
      paddingHorizontal: dp(29),
      backgroundColor: p.control,
      // tv-material's `ButtonDefaults.ContainerShape` is `CircleShape`: a pill.
      borderRadius: 999,
      borderWidth: dp(1),
      borderColor: p.line,
    },
    emphasis: {
      borderWidth: dp(2),
      borderColor: p.text,
      paddingVertical: dp(12),
      paddingHorizontal: dp(28),
    },
    buttonText: { ...p.reading, color: p.text },
    buttonFocused: {
      backgroundColor: p.focusFill,
      borderWidth: dp(2),
      borderColor: p.focusLine,
      paddingVertical: dp(12),
      paddingHorizontal: dp(28),
    },
    buttonTextFocused: { color: p.focusText },
    // Fire's tabs are 6 by 12 dp. As above, the padding gives up what the heavier border takes.
    compact: { paddingVertical: dp(6), paddingHorizontal: dp(14) },
    compactHeavy: { paddingVertical: dp(5), paddingHorizontal: dp(13) },
    disabled: { opacity: 0.4 },
    row: {
      minHeight: dp(64),
      paddingVertical: dp(8),
      paddingHorizontal: dp(16),
      flexDirection: "row",
      alignItems: "center",
      gap: dp(24),
      backgroundColor: p.control,
      borderRadius: dp(p.radius),
      borderWidth: dp(1),
      borderColor: p.line,
    },
    rowFocused: ring,
    // A field keeps its fill and gets a ring, not only a colour.
    focused: ring,
  });
};

/** The older look: the guide's palette, the accent fill with ink text, and a 4 dp ring round a field. */
const guideStylesFor = (c: GuideColors, dp: (n: number) => number) =>
  sheet(
    {
      text: c.textPrimary,
      muted: c.textSecondary,
      error: c.error,
      control: c.card,
      line: c.line,
      radius: 8,
      focusLine: c.focusFill,
      focusFill: c.focusFill,
      focusText: c.focusText,
      ring: 4,
      heading: {},
      reading: {},
    },
    dp,
  );

/** Fire's `SetFocusStyle` and `SetupTheme`: Jost headlines, Plus Jakarta Sans, and one amber outline with a faint fill. */
const setStylesOf = (look: GuideTheme) => {
  const set = SET_COLORS[look];
  return (_: GuideColors, dp: (n: number) => number) =>
    sheet(
      {
        text: set.textPrimary,
        muted: set.textSecondary,
        error: set.coralPilot,
        control: set.fieldFill,
        line: set.fieldBorder,
        radius: SET_RADIUS.field,
        focusLine: set.focusAmber,
        focusFill: set.focusFill,
        focusText: set.textPrimary,
        ring: SET_FOCUS.outlineWidth,
        heading: { fontFamily: setFontFor("Jost", "700") },
        reading: { fontFamily: setFontFor("PlusJakartaSans", "400") },
      },
      dp,
    );
};

// One function for each appearance, so that useScaledStyles keeps its sheet.
const SET_STYLES_FOR = {
  dark: setStylesOf("dark"),
  light: setStylesOf("light"),
};
