// The guide's Settings sheet, apart from React so it can be tested without a renderer. No React or Vega imports.
//
// The Fire's sheet (feature/guide ui/GuideSettings.kt at 94c4c413): rows in groups, each group a teletype flag over its rows; Up and Down
// move between rows, Select on an Action row does it (or asks first), Back closes. Vega starts with the Account group's one row, Sign out
// (`SettingsRow.SignOut`, `SettingsGroup.Account`); the other rows come with their own changes.

/** A row of the sheet. */
export type SettingsRow = "signOut";

export interface SettingsGroup {
  /** The teletype flag over the group's rows (Fire `guide_settings_group_*`). */
  readonly flag: string;
  readonly rows: readonly SettingsRow[];
}

/** The groups, top to bottom. */
export const SETTINGS_GROUPS: readonly SettingsGroup[] = [
  { flag: "Account", rows: ["signOut"] },
];

/** The rows' labels (Fire `guide_settings_sign_out`). */
export const SETTINGS_LABELS: Readonly<Record<SettingsRow, string>> = {
  signOut: "Sign out",
};

const ROWS: readonly SettingsRow[] = SETTINGS_GROUPS.flatMap((g) => g.rows);

export type SheetKey = "up" | "down" | "select" | "back";

export interface SheetState {
  /** The row under the D-pad. */
  readonly row: SettingsRow;
}

export function openSheet(): SheetState {
  return { row: ROWS[0] };
}

/** The new state and what the key asked: "close" (Back) or the row Select chose; null for a move. */
export function pressSheet(
  state: SheetState,
  key: SheetKey,
): { state: SheetState; effect: SettingsRow | "close" | null } {
  const at = ROWS.indexOf(state.row);
  switch (key) {
    case "back":
      return { state, effect: "close" };
    case "select":
      return { state, effect: state.row };
    case "up":
      return { state: { row: ROWS[Math.max(at - 1, 0)] }, effect: null };
    case "down":
      return {
        state: { row: ROWS[Math.min(at + 1, ROWS.length - 1)] },
        effect: null,
      };
  }
}
