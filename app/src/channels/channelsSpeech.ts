import { formatClock } from "../guide/guideDetails";
import {
  choiceText,
  confirmText,
  HOUSEHOLD_FOCUS,
  NEW_FOCUS,
  optInText,
  proText,
  panelChoices,
  resetText,
  rowNote,
  rowStatus,
  swapText,
  type ChannelRow,
  type ChannelsScreen,
} from "./channelsModel";

/** The line under "Use my collections": what the switch does and when a change starts. */
export function householdHint(changesAtMs: number): string {
  return `Built-in channels can use collections you made. Changes start at ${formatClock(changesAtMs)} tomorrow.`;
}

/** The row with `id`, or null. */
export function rowWith(screen: ChannelsScreen, id: string): ChannelRow | null {
  return screen.rows[screen.rowIndex.get(id) ?? -1] ?? null;
}

/** The line at a panel's head: the channel's name (actions, number picker), else the question the panel asks. */
export function panelTitle(screen: ChannelsScreen): string {
  const panel = screen.panel;
  if (panel === null) return resetText();
  if (panel.kind === "confirmOptIn")
    return optInText(rowWith(screen, panel.id)?.name ?? "");
  if (panel.kind === "swap") return swapText(panel.number, panel.holderName);
  if (panel.kind === "pro") return proText(panel.need);
  return rowWith(screen, panel.id)?.name ?? "";
}

/** The labels of the choices under the focus, in order. The number panel has none: it draws its digits instead. */
export function panelLabels(screen: ChannelsScreen): readonly string[] {
  // The Pro note is closed, not cancelled.
  if (screen.panel?.kind === "pro") return ["OK"];
  return panelChoices(screen).map((choice) =>
    choice === "confirm" ? confirmText(screen.panel) : choiceText(choice),
  );
}

/**
 * What a screen reader is told the focus is on, as Fire says it (`ChannelsAnnounce`). The screen moves its own focus, so
 * the reader cannot follow it by itself.
 */
export function focusSpeech(
  screen: ChannelsScreen,
  changesAtMs: number,
): string {
  const { panel, picker, about, confirmingReset, focus } = screen;
  if (panel !== null || about !== null || confirmingReset) {
    if (panel?.kind === "number" && picker !== null) {
      return `Digit ${picker.at + 1} of ${picker.digits.length}, ${picker.digits[picker.at]}`;
    }
    const label = panelLabels(screen)[screen.choice] ?? "";
    // The question is said with its choices, so it is heard when the panel opens.
    const asks =
      panel === null
        ? about === null
        : panel.kind === "confirmOptIn" || panel.kind === "swap";
    return asks ? `${panelTitle(screen)}. ${label}` : label;
  }
  if (focus === HOUSEHOLD_FOCUS) {
    return `Use my collections, ${householdHint(changesAtMs)}, ${screen.household ? "On" : "Off"}`;
  }
  if (focus === NEW_FOCUS) return "New channel";
  if (focus === "reset") return "Reset channels";
  const row = rowWith(screen, focus);
  if (row === null) return "";
  return [
    row.number === null ? "" : String(row.number),
    row.name,
    row.labels,
    rowStatus(row),
    rowNote(row),
  ]
    .filter((part) => part !== "")
    .join(", ");
}
