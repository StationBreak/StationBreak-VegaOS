// The guide's Settings sheet, apart from React so it can be tested without a renderer. No React or Vega imports.
//
// The Fire's sheet (feature/guide ui/GuideSettings.kt at 94c4c413): rows in groups, each group a teletype flag over its rows; Up and Down
// move between rows, Select on an Action row does it (or asks first), Back closes. Vega has the Picture group's Appearance and Screen fit, the Playback group's channel-change style, where there is a server
// the Library group (the Fire's [Libraries, SyncNow]; SyncNow is Update library, a rebuild of the lineup here) and the Account group's Sign
// out; the other rows and groups come with their own changes.
// Family Mode (Fire: Kids Mode, renamed) switches the rows that could sidestep it off (`KIDS_LOCKED_ROWS`): see `isInert`.

import {
  backHint,
  changeHint,
  okHint,
  type KeyHintPair,
} from "../layout/keyHints";
import {
  FAMILY_CAPS,
  FAMILY_CAP_CHANNELS,
  FAMILY_CAP_WORDS,
} from "@stationbreak/core";
import type { KidsCap } from "@stationbreak/core";

/** A row of the sheet. */
export type SettingsRow =
  | "appearance"
  | "screenFit"
  | "channelChange"
  | "familyMode"
  | "familyCap"
  | "changePin"
  | "libraries"
  | "update"
  | "signOut"
  | "userGuide";

/**
 * How a row behaves (Fire `SettingsRow` kinds): a Link opens another screen (drawn with a chevron), an Action does something, a Choice
 * shows its value and Select cycles it (the sheet does that itself: it is never asked of the screen).
 */
export const SETTINGS_KINDS: Readonly<
  Record<SettingsRow, "link" | "action" | "choice">
> = {
  appearance: "choice",
  screenFit: "choice",
  channelChange: "choice",
  // Fire `RowKind`: Family Mode is an Action (its value is On or Off), the cap a segmented Choice, Change PIN an Action.
  familyMode: "action",
  familyCap: "choice",
  changePin: "action",
  libraries: "link",
  update: "action",
  signOut: "action",
  userGuide: "link",
};

export interface SettingsGroup {
  /** The teletype flag over the group's rows (Fire `guide_settings_group_*`). */
  readonly flag: string;
  readonly rows: readonly SettingsRow[];
}

/** What the sheet has rows for. */
export interface SheetOptions {
  /** There is a server whose libraries can be changed (not the demo data). */
  readonly libraries: boolean;
  /** Family Mode's state, when the app has a lock to show: its group is there. Absent: no lock, no group. */
  readonly family?: FamilyView;
}

/**
 * What the Family Mode rows show (Fire `SettingsValues.kidsOn`, `kidsPinSet`, `kidsCap`, `kidsKnown`). `known` is false until the
 * stored lock has been read: the value shows a dash, only OK on Family Mode acts (the turn-off PIN pad), and the lock counts as on (closed).
 */
export interface FamilyView {
  readonly known: boolean;
  readonly enabled: boolean;
  readonly pinSet: boolean;
  readonly cap: KidsCap;
  /** The hours of operation have put the TV off the air: the lock is on for every channel, whatever `enabled` says. */
  readonly offAir?: boolean;
}

/** The groups, top to bottom (the Fire's order: Library, then Account). */
export function groupsFor(options: SheetOptions): readonly SettingsGroup[] {
  const account: SettingsGroup = { flag: "Account", rows: ["signOut"] };
  // "Library" is Fire's own group flag (`guide_settings_group_library`).
  // Fire `guide_settings_group_picture`: Appearance, then Screen fit.
  const picture: SettingsGroup = {
    flag: "Picture",
    rows: ["appearance", "screenFit"],
  };
  // Fire `guide_settings_group_playback`; its other row, volume levelling, is not ported.
  const help: SettingsGroup = { flag: "Help", rows: ["userGuide"] };
  const playback: SettingsGroup = { flag: "Playback", rows: ["channelChange"] };
  // Fire `guide_settings_group_kids`, now "Family Mode": the mode, its cap, and Change PIN only with a PIN set and the mode off. Fire's
  // hours of operation row (Pro) is not here.
  const family = options.family;
  const familyGroup: readonly SettingsGroup[] =
    family === undefined
      ? []
      : [
          {
            flag: "Family Mode",
            rows:
              family.known && family.pinSet && !family.enabled
                ? ["familyMode", "familyCap", "changePin"]
                : ["familyMode", "familyCap"],
          },
        ];
  return options.libraries
    ? [
        picture,
        playback,
        ...familyGroup,
        { flag: "Library", rows: ["libraries", "update"] },
        account,
        help,
      ]
    : [picture, playback, ...familyGroup, account, help];
}

export function rowsOf(groups: readonly SettingsGroup[]): SettingsRow[] {
  return groups.flatMap((g) => g.rows);
}

/** The rows' labels (Fire `guide_settings_sign_out`). */
export const SETTINGS_LABELS: Readonly<Record<SettingsRow, string>> = {
  // Fire `guide_settings_appearance`, `guide_settings_screen_fit`.
  appearance: "Appearance",
  screenFit: "Screen fit",
  // Fire `guide_settings_channel_change`.
  channelChange: "When changing channel",
  // Fire `guide_settings_kids_mode`, `guide_settings_kids_cap`, `guide_settings_change_pin`.
  familyMode: "Family Mode",
  familyCap: "Channels up to",
  changePin: "Change PIN",
  libraries: "Libraries",
  // Fire `guide_settings_sync_now`.
  update: "Update library",
  signOut: "Sign out",
  userGuide: "User guide",
};

export type SheetKey = "up" | "down" | "select" | "back";

export interface SheetState {
  /** The row under the D-pad. */
  readonly row: SettingsRow;
}

export function openSheet(rows: readonly SettingsRow[]): SheetState {
  return { row: rows[0] };
}

/** The new state and what the key asked: "close" (Back) or the row Select chose; null for a move. */
export function pressSheet(
  state: SheetState,
  key: SheetKey,
  rows: readonly SettingsRow[],
): { state: SheetState; effect: SettingsRow | "close" | null } {
  const at = rows.indexOf(state.row);
  switch (key) {
    case "back":
      return { state, effect: "close" };
    case "select":
      return { state, effect: state.row };
    case "up":
      return { state: { row: rows[Math.max(at - 1, 0)] }, effect: null };
    case "down":
      return {
        state: { row: rows[Math.min(at + 1, rows.length - 1)] },
        effect: null,
      };
  }
}

/** The rows Family Mode switches off while it is on (Fire `KIDS_LOCKED_ROWS`, the ones Vega has: Libraries, Update library, Sign out). */
const LOCKED_ROWS: readonly SettingsRow[] = ["libraries", "update", "signOut"];

/** Fire `guide_kids_locked`: the line under a row Family Mode has switched off. */
export const LOCKED_NOTE = "Turn off Family Mode first";

/** Whether Family Mode has switched `row` off: it does nothing and shows the note. Unknown counts as on (closed), as in Fire. */
export function isInert(row: SettingsRow, family: FamilyView | undefined) {
  return (
    family !== undefined &&
    (!family.known ||
      family.enabled ||
      (family.offAir !== undefined && family.offAir !== false)) &&
    LOCKED_ROWS.includes(row)
  );
}

/** Fire `guide_kids_on` / `guide_kids_off` / `guide_kids_unknown`: Family Mode's value. */
export function familyValue(family: FamilyView): string {
  if (!family.known) return "\u2026";
  return family.enabled ? "On" : "Off";
}

/** The cap row's three words, narrowest first (Fire `guide_kids_cap_*`: Tots, Kids, Teens), and the chosen one (null: unknown). */
export function capOptions(family: FamilyView) {
  return {
    words: FAMILY_CAPS.map((c) => FAMILY_CAP_WORDS[c]),
    selected: family.known ? FAMILY_CAPS.indexOf(family.cap) : null,
  };
}

/** What OK does on the Family Mode row, in the hint row (Fire `guide_hint_kids_*`). */
export function familyOkHint(family: FamilyView): string | null {
  // Unread counts as on (Fire `kidsOn` true until `kidsKnown`): OK asks for the PIN to turn it off.
  if (!family.known || family.enabled) return "Turn off";
  return family.pinSet ? "Turn on" : "Set a PIN";
}

/**
 * What a Family Mode key asks of the app (Fire `kidsModeStep`, `kidsChanged`): the screen does it. The PIN pad is the lock's part and comes
 * with it: until then nothing offers these (no `family` view, no rows).
 */
export type FamilyIntent =
  | { readonly kind: "turnOn" }
  | { readonly kind: "pin"; readonly purpose: "set" | "turnOff" | "change" }
  | { readonly kind: "cap"; readonly cap: KidsCap }
  | { readonly kind: "capWithPin"; readonly cap: KidsCap };

// Fire `kidsModeStep`: on (and unread, which counts as on) asks the PIN to turn off; off with a PIN turns on; off without one asks to set it.
const modeStep = (family: FamilyView): FamilyIntent =>
  !family.known || family.enabled
    ? { kind: "pin", purpose: "turnOff" }
    : !family.pinSet
      ? { kind: "pin", purpose: "set" }
      : { kind: "turnOn" };

/** OK on a Family Mode row (Fire: the sheet's own step): Family Mode does what the hint says, the cap goes round, Change PIN asks for the PIN. */
export function familySelect(
  row: SettingsRow,
  family: FamilyView,
): FamilyIntent | null {
  if (row === "familyMode") return modeStep(family);
  if (!family.known) return null;
  // Change PIN is only on the sheet with a PIN set and the mode off (`groupsFor`); a key for it with the sheet changed under it asks nothing.
  if (row === "changePin") {
    return family.pinSet && !family.enabled
      ? { kind: "pin", purpose: "change" }
      : null;
  }
  if (row === "familyCap") {
    const next =
      FAMILY_CAPS[(FAMILY_CAPS.indexOf(family.cap) + 1) % FAMILY_CAPS.length];
    return family.enabled
      ? { kind: "capWithPin", cap: next }
      : { kind: "cap", cap: next };
  }
  return null;
}

/**
 * Left and Right (Fire `kidsModeChanged`, `kidsChanged`). On Family Mode, Right is On and Left is Off: toward the state it is in does nothing, and
 * toward the other asks for what OK would. On the cap, no wrap and nothing at the ends; with Family Mode on the PIN is asked first.
 */
export function familyArrow(
  row: SettingsRow,
  key: "left" | "right",
  family: FamilyView,
): FamilyIntent | null {
  if (!family.known) return null;
  if (row === "familyMode") {
    return (key === "right") === family.enabled ? null : modeStep(family);
  }
  if (row === "familyCap") {
    const at = FAMILY_CAPS.indexOf(family.cap);
    const to = key === "left" ? at - 1 : at + 1;
    if (to < 0 || to >= FAMILY_CAPS.length) return null;
    const cap = FAMILY_CAPS[to];
    return family.enabled ? { kind: "capWithPin", cap } : { kind: "cap", cap };
  }
  return null;
}

// The help well's words (Fire `settingsHelpOf`, strings `guide_help_family_*`, `guide_help_change_pin`). None names a way round Family Mode.
const HELP_OFF =
  "Keeps this TV to the channels of its cap. Turning it off needs your PIN.";
const HELP_ON =
  "Only the channels of its cap play. Everything above stays hidden until the PIN turns Family Mode off.";
const HELP_CAP = "Changing the cap while Family Mode is on needs your PIN.";
const HELP_CHANGE_PIN =
  "Change the PIN that guards Family Mode. You need the old one.";

// The help well's words for the rows that are not Family Mode's (Fire `guide_help_*`). Update library's second sentence is true here too: the
// live screen refreshes the lineup from the server on its own (`refreshBehind`).
const HELP_PLAIN: Readonly<Partial<Record<SettingsRow, string>>> = {
  appearance: "Dark for a dim room, Light for a bright one.",
  screenFit:
    "Safe keeps text away from the edge on TVs that crop. Edge uses the whole screen.",
  channelChange:
    "What you see between channels: Stan's stand-by card, or static like an old set.",
  libraries: "Choose which of your libraries make channels.",
  update:
    "Looks for new and changed titles. StationBreak also does this on its own.",
  signOut: "Signs this TV out of your server. Your channels are kept.",
  userGuide: "Shows a QR code for the user guide, to scan with your phone.",
};

/**
 * What the help well says under the row (Fire `settingsHelpOf`). A row Family Mode has switched off says the locked note and nothing else;
 * Family Mode and its cap say nothing until the stored lock has been read, so the well never states a cap that is not known. The cap's line
 * leads with the channels of the cap now chosen. Null: the well stays empty.
 */
export function helpOf(
  row: SettingsRow,
  family: FamilyView | undefined,
): { readonly text: string; readonly locked: boolean } | null {
  if (isInert(row, family)) return { text: LOCKED_NOTE, locked: true };
  const plain = HELP_PLAIN[row];
  if (plain !== undefined) return { text: plain, locked: false };
  if (family === undefined || !family.known) return null;
  switch (row) {
    case "familyMode":
      return { text: family.enabled ? HELP_ON : HELP_OFF, locked: false };
    case "familyCap":
      return {
        text: `${FAMILY_CAP_CHANNELS[family.cap]} ${HELP_CAP}`,
        locked: false,
      };
    case "changePin":
      return { text: HELP_CHANGE_PIN, locked: false };
    default:
      return null;
  }
}

/**
 * What a screen reader hears for the focused row (Fire `spokenOf`, `guide_settings_spoken[_help]`): the label, the value, then the explainer.
 * `choice` is the value a Picture or Playback choice row shows. A locked row says its note as the value and no explainer. Null when the well
 * has nothing for the row: the sheet says nothing extra.
 */
export function spokenHelp(
  row: SettingsRow,
  family: FamilyView | undefined,
  choice?: string,
): string | null {
  const help = helpOf(row, family);
  if (help === null) return null;
  if (help.locked) return `${SETTINGS_LABELS[row]}, ${help.text}`;
  const value =
    choice ??
    (family === undefined
      ? null
      : row === "familyMode"
        ? familyValue(family)
        : row === "familyCap"
          ? FAMILY_CAP_WORDS[family.cap]
          : null);
  return value === null
    ? `${SETTINGS_LABELS[row]}, ${help.text}`
    : `${SETTINGS_LABELS[row]}, ${value}. ${help.text}`;
}

/**
 * The hint row's pairs for the focused row (Fire `settingsHintOf`): `◂ ▸ Change` on a choice (and on Family Mode once read), what OK does in
 * the row's own verb, Back last. A row Family Mode has switched off has no OK: only Back.
 */
export function hintsOf(
  row: SettingsRow,
  family: FamilyView | undefined,
): readonly KeyHintPair[] {
  const back = backHint("Close");
  if (isInert(row, family)) return [back];
  const kind = SETTINGS_KINDS[row];
  const ok =
    row === "familyMode" && family !== undefined
      ? (familyOkHint(family) ?? "Choose")
      : row === "changePin"
        ? "Change"
        : row === "update"
          ? "Update"
          : row === "signOut"
            ? "Sign out"
            : kind === "choice"
              ? "Next"
              : kind === "link"
                ? "Open"
                : "Choose";
  const change =
    kind === "choice" ||
    (row === "familyMode" && family !== undefined && family.known);
  return change ? [changeHint("Change"), okHint(ok), back] : [okHint(ok), back];
}

/**
 * Left and Right on a choice row's own value (Fire `stepped`): back or on through `values`, stopping at the ends. Null when it stays as it is.
 */
export function choiceArrow<T>(
  values: readonly T[],
  current: T,
  key: "left" | "right",
): T | null {
  const to = values.indexOf(current) + (key === "left" ? -1 : 1);
  return to < 0 || to >= values.length ? null : values[to];
}

/**
 * Where the rows' scroll should be so the focused row is on screen (Fire: the rows are a scrolling column between the title and the well, and
 * the focus keeps the row in it). `top` and `height` are the focused row's place in the scrolled content (with its group's flag, for the first
 * row of a group), `offset` and `view` the scroll now and the height of the window onto it. Returns the new offset, or null when the row is
 * already whole in view. A row taller than the window shows its top.
 */
export function scrollTargetFor(
  offset: number,
  view: number,
  top: number,
  height: number,
): number | null {
  if (![offset, view, top, height].every(Number.isFinite) || view <= 0) {
    return null;
  }
  if (top < offset) return Math.max(0, top);
  if (top + height > offset + view)
    return Math.max(0, Math.min(top, top + height - view));
  return null;
}

/**
 * The height the scrolling rows get: what is left of the sheet's `inner` height after its `title` and its `foot` (the help well, which may grow past
 * its two reserved lines, and the hints), so the foot never overlaps a row (Fire: the rows are the weighted part and give up room to the well).
 * Null until all three are measured (the rows then flex to fit); never negative.
 */
export function rowsHeightFor(
  inner: number | null,
  title: number | null,
  foot: number | null,
): number | null {
  if (inner === null || title === null || foot === null) return null;
  if (![inner, title, foot].every(Number.isFinite)) return null;
  return Math.max(0, inner - title - foot);
}

/**
 * The offset of the rows' window (the sheet moves its content itself, never the platform) that keeps the focused row inside it: `offset` now, the
 * window's `view` height, the content's height, and the row's `top` and `height` in the content. The result is always within 0 and the end of the
 * content, so a window that shrank (the well grew) or a content that changed size is brought back to a legal place with the row in it.
 */
export function windowOffsetFor(
  offset: number,
  view: number,
  content: number,
  top: number,
  height: number,
): number {
  if (![offset, view, content, top, height].every(Number.isFinite)) return 0;
  const end = Math.max(0, content - view);
  const now = Math.min(Math.max(0, offset), end);
  const to = scrollTargetFor(now, view, top, height);
  return Math.min(Math.max(0, to ?? now), end);
}

/**
 * `offset` moved on so that no note line is left cut by the window's bottom or under its `fade` (#711: "Turn off Family Mode first" read as
 * overlapping the help well): as far as each such note needs, never past the content's end, and never past `limit`, which keeps the focused
 * row in view. A note that cannot be cleared that way is left as it was. `notes` are their places in the content, top to bottom.
 */
export function noteClearOffset(
  offset: number,
  view: number,
  content: number,
  limit: number,
  fade: number,
  notes: readonly { readonly top: number; readonly bottom: number }[],
): number {
  const end = Math.max(0, content - view);
  let to = offset;
  for (const { top, bottom } of notes) {
    if (to >= end || top >= to + view || bottom <= to + view - fade) continue;
    const next = Math.min(end, bottom + fade - view);
    if (next <= limit) to = next;
  }
  return to;
}

/**
 * Which edges of the rows' window have more beyond them (Fire `scrollEdgeFade`: a fade at the top once scrolled down, at the bottom while more
 * remains, none at an edge with nothing beyond it): `offset` into the content, the window's `view` height and the `content` height. A pixel of
 * slack either way, so layout rounding never shows a fade over nothing. Anything not a number fades nothing.
 */
export function edgeFadesFor(
  offset: number,
  view: number,
  content: number,
): { readonly top: boolean; readonly bottom: boolean } {
  if (![offset, view, content].every(Number.isFinite)) {
    return { top: false, bottom: false };
  }
  return { top: offset > 1, bottom: content - view - offset > 1 };
}

/**
 * The fade as stacked strips (Vega has no gradient primitive in this app): `FADE_STEPS` strips each `FADE_STRIP` design px tall (together Fire's 24 dp,
 * 48 px at the design scale), the strip at the window's edge the most opaque. Each is the sheet's own colour at this opacity.
 */
export const FADE_OPACITIES: readonly number[] = Object.freeze([
  0.92, 0.75, 0.57, 0.4, 0.24, 0.1,
]);
export const FADE_STRIP = 8;
