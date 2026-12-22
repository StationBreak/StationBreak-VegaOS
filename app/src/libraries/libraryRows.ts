// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type { Library } from "@stationbreak/core";

// The rows and words of Settings, Libraries (Fire `LibrariesRows.kt`, `LibrariesSettingsState.kt`, `LibrariesSpeech.kt`, strings
// `settings_libraries_*`), apart from React. Names and ticks only; nothing here is logged.

export const LIBRARIES_PANEL_TEXT = {
  title: "Libraries",
  signedIn: (server: string) => `Signed in to ${server}`,
  loading: "Asking the server for its libraries…",
  unavailable:
    "Can’t reach the server. These are the libraries this TV uses. You can change them when it’s back.",
  saving: "Saving…",
  removing: "Removing…",
  adding: "Adding…",
  saved: "Saved.",
  lastLibrary: "Keep at least one library.",
  failed: "Couldn’t change your libraries. Try again.",
  notListed: "The server isn’t showing that library right now.",
  unnamed: "A library this TV uses",
  ticked: "Selected",
  unticked: "Not ticked",
} as const;

export type Notice = "LastLibrary" | "Saved" | "Failed" | "NotListed";

export const noticeText = (notice: Notice): string =>
  ({
    LastLibrary: LIBRARIES_PANEL_TEXT.lastLibrary,
    Saved: LIBRARIES_PANEL_TEXT.saved,
    Failed: LIBRARIES_PANEL_TEXT.failed,
    NotListed: LIBRARIES_PANEL_TEXT.notListed,
  })[notice];

/** Where the screen is: asking the server, showing its libraries, or showing the stored ones read-only. */
export type PanelPhase = "Loading" | "Listed" | "Unavailable";

/**
 * One library on the screen. `name` is null when no listing named it. `ticked` is what the viewer last asked for, else the stored
 * choice; `pending` is a press whose change is not finished; `adding` is a stored tick whose library is still being read.
 */
export interface LibraryRow {
  readonly id: string;
  readonly name: string | null;
  readonly ticked: boolean;
  readonly pending: boolean;
  readonly adding: boolean;
}

/** The line under a row: a tick not stored yet (Saving) or being read (Adding), an untick not finished (Removing), else none. */
export const rowStatusText = (row: LibraryRow): string | null =>
  !row.pending
    ? null
    : row.adding
      ? LIBRARIES_PANEL_TEXT.adding
      : row.ticked
        ? LIBRARIES_PANEL_TEXT.saving
        : LIBRARIES_PANEL_TEXT.removing;

export const rowName = (row: LibraryRow): string =>
  row.name ?? LIBRARIES_PANEL_TEXT.unnamed;

export const tickText = (row: LibraryRow): string =>
  row.ticked ? LIBRARIES_PANEL_TEXT.ticked : LIBRARIES_PANEL_TEXT.unticked;

/** What a screen reader says for a row: its name, then its line when it has one (Fire `spokenOf`). */
export function spokenOf(row: LibraryRow): string {
  const status = rowStatusText(row);
  return status === null ? rowName(row) : `${rowName(row)}, ${status}`;
}

/** `ticks` with each press applied: a library pressed is ticked or not as it asks (Fire `wantedAs`). */
export function wantedAs(
  ticks: ReadonlySet<string>,
  wanted: ReadonlyMap<string, boolean>,
): ReadonlySet<string> {
  const out = new Set(ticks);
  for (const [id, on] of wanted) {
    if (on) out.add(id);
    else out.delete(id);
  }
  return out;
}

export interface RowsInput {
  readonly phase: PanelPhase;
  readonly listed: readonly Library[];
  /** The stored choice; null when there is none to show. */
  readonly stored: ReadonlySet<string> | null;
  /** The names earlier listings gave. */
  readonly names: ReadonlyMap<string, string>;
  /** The presses not stored yet, by library: ticked or not. */
  readonly wanted: ReadonlyMap<string, boolean>;
  /** The libraries the change out carries. */
  readonly sending: ReadonlySet<string>;
  /** Those of them that are stored ticks, now being read. */
  readonly adding: ReadonlySet<string>;
}

/**
 * The rows in `phase` (Fire `libraryRows`): the listed libraries in the server's order, then the stored ones it left out (shown ticked
 * until their untick is stored); read-only, the stored ones alone, when the server could not be asked.
 */
export function libraryRows(input: RowsInput): readonly LibraryRow[] {
  const { phase, listed, stored, names, wanted, sending, adding } = input;
  if (phase === "Loading") return [];
  const have = stored ?? new Set<string>();
  const row = (id: string, name: string | null): LibraryRow => {
    const want = wanted.get(id);
    const pending =
      want !== undefined && (want !== have.has(id) || sending.has(id));
    const ticked = want ?? have.has(id);
    // Unticked again while being read: it is Removing, not Adding.
    return { id, name, ticked, pending, adding: ticked && adding.has(id) };
  };
  const nameOf = (id: string) => names.get(id) ?? null;
  const byName = (a: string, b: string) => {
    const na = nameOf(a);
    const nb = nameOf(b);
    if ((na === null) !== (nb === null)) return na === null ? 1 : -1;
    const order = (na ?? "")
      .toLowerCase()
      .localeCompare((nb ?? "").toLowerCase());
    return order !== 0 ? order : a < b ? -1 : a > b ? 1 : 0;
  };
  // A left-out library unticked stays, as removing, until its untick is stored.
  const known = new Set([...have, ...wantedAs(have, wanted)]);
  if (phase === "Unavailable") {
    return [...known].sort(byName).map((id) => row(id, nameOf(id)));
  }
  const listedIds = new Set(listed.map((l) => l.id as string));
  const leftOut = [...known].filter((id) => !listedIds.has(id)).sort(byName);
  return [
    ...listed.map((l) => row(l.id, l.name)),
    ...leftOut.map((id) => row(id, nameOf(id))),
  ];
}
