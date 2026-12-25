// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The buttons and chips of the Select banner and where the focus is (Fire v1.0.0 ui/BannerActions.kt `ActionsRow` and `Chips`, ui/LiveKeys.kt
// `movesBetweenButtons`, ui/TrackPicker.kt). Fire's row is Live (only while paused or behind), Info, Last (only with a previous channel) and
// the Audio, Subtitles and Version chips; here it is Live, Last and the chips: Info is not built (owner call). A chip with nothing to choose
// from is shown and takes no focus (Fire `Chip`). No React or Vega imports.

import type {
  ChipValue,
  TrackPickerChoice,
  TrackPicker,
  TrackPickerRow,
  TrackPickers,
} from "@stationbreak/core";
import type { BannerLabel } from "./bannerLabel";

export type ActionKey = "live" | "info" | "last";
/** The chips, by the key `trackPickers` names its pickers with. */
export type ChipKey = "audio" | "subtitles" | "version";
/** Everything on the row that can hold the focus. */
export type RowKey = ActionKey | ChipKey;

/** The words on the buttons (Fire strings `live_action_live`, `live_action_last`). */
export const ACTION_WORDS: Readonly<Record<ActionKey, string>> = {
  live: "Live",
  info: "Info",
  last: "Last",
};

/** The chips' names (Fire strings `live_chip_audio`, `live_chip_subtitles`, `live_chip_version`). */
export const CHIP_NAMES: Readonly<Record<ChipKey, string>> = {
  audio: "Audio",
  subtitles: "Subtitles",
  version: "Version",
};

/** The word a state has on a chip (Fire `live_chip_none`, `live_track_off`, `live_track_unknown`). */
export function chipText(value: ChipValue): string {
  switch (value.kind) {
    case "text":
      return value.text;
    case "off":
      return "Off";
    case "none":
      return "None";
    case "unknown":
      return "Unknown";
  }
}

/**
 * The chips drawn, left to right (Fire `Chips`): Audio and Version only when what plays is known (Fire: `audioChip` and `versionChip` are
 * null otherwise), Subtitles always. None before the first look at what plays.
 */
export function chipsShown(pickers: TrackPickers | null): ChipKey[] {
  if (pickers === null) return [];
  return [
    ...(pickers.audio.chip.value.kind === "text" ? (["audio"] as const) : []),
    "subtitles",
    ...(pickers.version.chip.value.kind === "text"
      ? (["version"] as const)
      : []),
  ];
}

/** The buttons shown, left to right: Live while the viewer is paused or behind live, Info, then Last when a previous channel exists. */
export function actionsOf(behind: boolean, hasLast: boolean): ActionKey[] {
  return [
    ...(behind ? (["live"] as const) : []),
    "info",
    ...(hasLast ? (["last"] as const) : []),
  ];
}

/** What can hold the focus, left to right: the buttons, then the chips that have something to choose between (Fire `canPick`). */
export function itemsOf(
  behind: boolean,
  hasLast: boolean,
  pickers: TrackPickers | null,
): RowKey[] {
  return [
    ...actionsOf(behind, hasLast),
    ...chipsShown(pickers).filter((key) => pickers?.[key].chip.focusable),
  ];
}

/** The button that has the focus: `focus` while it is shown, else Info (Fire: Info has it as the row appears, and takes it when Live goes). */
export function focusedOf(
  items: readonly RowKey[],
  focus: RowKey | null,
): RowKey | null {
  if (focus !== null && items.includes(focus)) return focus;
  return items.includes("info") ? "info" : (items[0] ?? null);
}

/** Left or Right moves the focus one button and stops at the ends, as the row's focus search does. */
export function moveFocus(
  items: readonly RowKey[],
  focus: RowKey,
  direction: "left" | "right",
): RowKey | null {
  const at = items.indexOf(focusedOf(items, focus) ?? focus);
  if (at < 0) return null;
  return items[
    Math.min(
      items.length - 1,
      Math.max(0, at + (direction === "right" ? 1 : -1)),
    )
  ];
}

/** How many rows a picker shows at once (Fire `PickerMaxHeight`: eight rows of 32 dp and 2 dp between). */
export const PICKER_ROWS = 8;

/** A picker that is open over its chip: the row under the D-pad and the first row shown. */
export interface PickerOpen {
  readonly kind: ChipKey;
  readonly focus: number;
  readonly top: number;
}

/** The Select banner's row: the buttons, the chips' pickers as they were when it opened, the focus and the picker open over it, if any. */
export interface RowState {
  /** The chip whose last switch did not take (Fire `switchFailed`): it reads "Couldn't switch" while this row is up. */
  readonly failed?: ChipKey | null;
  readonly hasLast: boolean;
  /** Null when nothing on the row can take it (the chips shown have nothing to choose from). */
  readonly focus: RowKey | null;
  readonly pickers: TrackPickers | null;
  readonly picker: PickerOpen | null;
}

/** The picker of `kind` opened on the row that plays (Fire: focus starts on the playing row, the list starts there when it can); null when it has no choice. */
export function openPicker(
  pickers: TrackPickers | null,
  kind: ChipKey,
): PickerOpen | null {
  const picker = pickers?.[kind];
  if (picker === undefined || !picker.chip.focusable) return null;
  const last = Math.max(0, picker.rows.length - PICKER_ROWS);
  return {
    kind,
    focus: picker.focusRow,
    top: Math.min(picker.focusRow, last),
  };
}

/** Up or Down moves one row and stops at the ends (Fire: the picker keeps the focus to itself); the list follows the focus. */
export function movePicker(
  open: PickerOpen,
  count: number,
  direction: "up" | "down",
): PickerOpen {
  const focus = Math.min(
    count - 1,
    Math.max(0, open.focus + (direction === "down" ? 1 : -1)),
  );
  const top =
    focus < open.top
      ? focus
      : focus >= open.top + PICKER_ROWS
        ? focus - PICKER_ROWS + 1
        : open.top;
  return { ...open, focus, top };
}

/** The row Select would choose in the open picker. */
export function pickedRow(
  pickers: TrackPickers,
  open: PickerOpen,
): TrackPickerRow | null {
  return pickers[open.kind].rows[open.focus] ?? null;
}

export interface ChipView {
  readonly key: ChipKey;
  readonly name: string;
  /** What plays; after a switch that did not take, still the previous choice's. */
  readonly value: string;
  /** The last switch from this chip did not take: it says "Couldn't switch" and still names `value` to a screen reader. */
  readonly failed: boolean;
  /** A button with a picker over it; else the chip is text and takes no focus. */
  readonly focusable: boolean;
  readonly focused: boolean;
}

export interface PickerView {
  readonly kind: ChipKey;
  /** The rows in view, `PICKER_ROWS` at most, and the one under the D-pad among them. */
  readonly rows: readonly {
    readonly label: string;
    readonly current: boolean;
    /** "brief pause" on the right of the row: choosing it re-tunes, and the heading does not already say so. */
    readonly pause: boolean;
  }[];
  readonly focus: number;
  /** When every row pauses the picture it is said once, over the rows. */
  readonly heading: boolean;
}

/** What the Select banner's row draws. */
export interface RowView {
  readonly buttons: readonly {
    readonly key: ActionKey;
    readonly focused: boolean;
  }[];
  readonly chips: readonly ChipView[];
  /** "Converting for this TV" at the right end of the chips (Fire: while the route is a transcode). */
  readonly transcoding: boolean;
  readonly picker: PickerView | null;
}

function pickerViewOf(picker: TrackPicker, open: PickerOpen): PickerView {
  const heading =
    picker.rows.length > 1 && picker.rows.every((r) => r.cost === "retune");
  return {
    kind: open.kind,
    rows: picker.rows.slice(open.top, open.top + PICKER_ROWS).map((r) => ({
      label: r.label,
      current: r.current,
      pause: r.cost === "retune" && !heading,
    })),
    focus: open.focus - open.top,
    heading,
  };
}

/** What to draw for a banner's row and which item has the focus; null for a banner without a row, or with nothing on it. */
export function rowViewOf(
  behind: boolean,
  row: RowState | null,
): RowView | null {
  if (row === null) return null;
  const items = itemsOf(behind, row.hasLast, row.pickers);
  const focus = focusedOf(items, row.focus);
  const pickers = row.pickers;
  const buttons = actionsOf(behind, row.hasLast).map((key) => ({
    key,
    focused: key === focus,
  }));
  const chips = chipsShown(pickers).map((key) => ({
    key,
    name: CHIP_NAMES[key],
    value: chipText(pickers?.[key].chip.value ?? { kind: "unknown" }),
    failed: row.failed === key,
    focusable: items.includes(key),
    focused: key === focus,
  }));
  return {
    buttons,
    chips,
    transcoding: pickers?.transcoding === true,
    picker:
      row.picker === null || pickers === null
        ? null
        : pickerViewOf(pickers[row.picker.kind], row.picker),
  };
}

/** The banner label of a switch from `choice`'s chip (Fire `SwitchPlan.label`: audio, subtitles or version), and the chip it reopens on (`chipOf`). */
export function switchOf(kind: TrackPickerChoice["kind"]): {
  readonly chip: ChipKey;
  readonly label: BannerLabel;
} {
  switch (kind) {
    case "audio":
      return { chip: "audio", label: "switchingAudio" };
    case "version":
      return { chip: "version", label: "switchingVersion" };
    default:
      return { chip: "subtitles", label: "switchingSubtitles" };
  }
}

/** What a chip says: "Couldn't switch" after a switch that did not take (Fire `live_switch_failed`), else its value. */
export function chipShown(chip: ChipView): string {
  return chip.failed ? "Couldn't switch" : chip.value;
}

/** What a screen reader says of a chip (Fire `live_chip_description`, `live_chip_description_failed`). */
export function chipSpoken(chip: ChipView): string {
  return chip.failed
    ? `${chip.name}, couldn't switch, still ${chip.value}`
    : `${chip.name}: ${chip.value}`;
}
