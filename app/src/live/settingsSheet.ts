// The guide's Settings sheet, apart from React so it can be tested without a renderer. No React or Vega imports.
//
// The Fire's sheet (feature/guide ui/GuideSettings.kt at 94c4c413): rows in groups, each group a teletype flag over its rows; Up and Down
// move between rows, Select on an Action row does it (or asks first), Back closes. Vega starts with the Account group's one row, Sign out
// (`SettingsRow.SignOut`, `SettingsGroup.Account`) and, where there is a server, the Library group: the Fire's [Libraries, SyncNow] (SyncNow is Update library, a rebuild of the lineup here); the other groups come with their own changes.
// TODO(#91): Fire locks the Libraries row under Kids Mode (`KIDS_LOCKED_ROWS`); Vega has no Kids Mode state yet, so nothing locks it.

/** A row of the sheet. */
export type SettingsRow = "libraries" | "update" | "signOut";

/** How a row behaves (Fire `SettingsRow` kinds): a Link opens another screen (drawn with a chevron), an Action does something. */
export const SETTINGS_KINDS: Readonly<Record<SettingsRow, "link" | "action">> =
  { libraries: "link", update: "action", signOut: "action" };

export interface SettingsGroup {
  /** The teletype flag over the group's rows (Fire `guide_settings_group_*`). */
  readonly flag: string;
  readonly rows: readonly SettingsRow[];
}

/** What the sheet has rows for. */
export interface SheetOptions {
  /** There is a server whose libraries can be changed (not the demo data). */
  readonly libraries: boolean;
}

/** The groups, top to bottom (the Fire's order: Library, then Account). */
export function groupsFor(options: SheetOptions): readonly SettingsGroup[] {
  const account: SettingsGroup = { flag: "Account", rows: ["signOut"] };
  // "Library" is Fire's own group flag (`guide_settings_group_library`).
  return options.libraries
    ? [{ flag: "Library", rows: ["libraries", "update"] }, account]
    : [account];
}

export function rowsOf(groups: readonly SettingsGroup[]): SettingsRow[] {
  return groups.flatMap((g) => g.rows);
}

/** The rows' labels (Fire `guide_settings_sign_out`). */
export const SETTINGS_LABELS: Readonly<Record<SettingsRow, string>> = {
  libraries: "Libraries",
  // Fire `guide_settings_sync_now`.
  update: "Update library",
  signOut: "Sign out",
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
