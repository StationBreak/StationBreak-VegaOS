// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type {
  Library,
  LibraryKind,
  MediaServerError,
} from "@stationbreak/core";
import { MAX_CHOSEN_LIBRARIES } from "../limits";
import { COLLECTIONS_DEFAULT, type CollectionsStart } from "./collectionsSetup";
import { defaultSelection } from "./librarySelection";

// The library picker's state machine (the Fire app's `LibrariesViewModel`, `LibrariesPhase`), apart from React so it can be
// tested without a renderer. Names and ticks only: no address, token or user.

/** Fire's `libraries_kind_*` strings. */
export const KIND_LABEL: Readonly<Record<LibraryKind, string>> = {
  Movies: "Movies",
  TvShows: "TV shows",
  Mixed: "Mixed content",
  HomeVideos: "Home videos",
  MusicVideos: "Music videos",
};

/**
 * The line under a library's name (Fire `LibraryRow`): its kind, unless the library is named after its kind ("Movies"), which
 * would say it twice and be read out twice.
 */
export function kindLine(library: Library): string | null {
  const kind = KIND_LABEL[library.kind];
  return kind.toLowerCase() === library.name.toLowerCase() ? null : kind;
}

export type PickerPhase =
  | "Loading"
  | "LoadFailed"
  | "NoLibraries"
  | "Choosing"
  | "Saving"
  | "SaveFailed";

export interface PickerState {
  readonly phase: PickerPhase;
  readonly libraries: readonly Library[];
  readonly selected: ReadonlySet<string>;
  /** Set in LoadFailed: what to say. */
  readonly error: MediaServerError | null;
  /** The "Use my collections" switch, and the value it started from (the account's stored setting; on if none). */
  readonly collections: boolean;
  readonly collectionsAtStart: boolean;
  /** The account already has a finalised lineup (a re-onboarding), so a change to the switch waits for tomorrow. */
  readonly lineupFinalised: boolean;
}

export const PICKER_START: PickerState = {
  phase: "Loading",
  libraries: [],
  selected: new Set(),
  error: null,
  collections: COLLECTIONS_DEFAULT.on,
  collectionsAtStart: COLLECTIONS_DEFAULT.on,
  lineupFinalised: COLLECTIONS_DEFAULT.finalised,
};

export type PickerAction =
  | {
      readonly kind: "Listed";
      readonly libraries: readonly Library[];
      /** The stored choice, when changing libraries after setup: what to tick (those still listed) instead of the defaults. */
      readonly initial?: ReadonlySet<string> | null;
      /** Where the "Use my collections" switch starts; the default when omitted. */
      readonly collections?: CollectionsStart;
    }
  | { readonly kind: "ListFailed"; readonly error: MediaServerError }
  | { readonly kind: "Toggle"; readonly id: string }
  | { readonly kind: "ToggleCollections" }
  | { readonly kind: "Done" }
  | { readonly kind: "SaveFailed" }
  | { readonly kind: "Retry" };

function editable(state: PickerState): boolean {
  return state.phase === "Choosing" || state.phase === "SaveFailed";
}

/** Done is available: the checklist is showing and something is ticked. After a failed Done it is the retry. */
export function canFinish(state: PickerState): boolean {
  return (
    editable(state) &&
    state.selected.size > 0 &&
    state.selected.size <= MAX_CHOSEN_LIBRARIES
  );
}

/** More ticked than one lineup is built from: Continue waits until some are cleared. */
export function tooManyTicked(state: PickerState): boolean {
  return editable(state) && state.selected.size > MAX_CHOSEN_LIBRARIES;
}

/** "Takes effect tomorrow." shows: the viewer changed the switch and the change waits for the next boundary (Fire `collectionsTomorrow`). */
export function collectionsTomorrow(state: PickerState): boolean {
  return (
    state.lineupFinalised && state.collections !== state.collectionsAtStart
  );
}

/** What Continue hands on for the switch: its value when the viewer changed it, else undefined (Fire writes it only if it differs from its start). */
export function collectionsChange(state: PickerState): boolean | undefined {
  return state.collections === state.collectionsAtStart
    ? undefined
    : state.collections;
}

function startingSelection(
  libraries: readonly Library[],
  initial: ReadonlySet<string> | null | undefined,
): ReadonlySet<string> {
  const kept = libraries.filter((l) => initial?.has(l.id) === true);
  return kept.length > 0
    ? new Set(kept.map((l) => l.id))
    : defaultSelection(libraries);
}

export function pickerReduce(
  state: PickerState,
  action: PickerAction,
): PickerState {
  switch (action.kind) {
    case "Listed": {
      if (action.libraries.length === 0) {
        return { ...PICKER_START, phase: "NoLibraries" };
      }
      const start = action.collections ?? COLLECTIONS_DEFAULT;
      return {
        phase: "Choosing",
        libraries: action.libraries,
        selected: startingSelection(action.libraries, action.initial),
        error: null,
        collections: start.on,
        collectionsAtStart: start.on,
        lineupFinalised: start.finalised,
      };
    }
    case "ListFailed":
      return { ...PICKER_START, phase: "LoadFailed", error: action.error };
    case "Toggle": {
      // Only a library the server listed can be ticked, and only while the checklist is editable.
      if (!editable(state)) return state;
      if (!state.libraries.some((l) => l.id === action.id)) return state;
      const selected = new Set(state.selected);
      if (selected.has(action.id)) selected.delete(action.id);
      else selected.add(action.id);
      return { ...state, phase: "Choosing", selected };
    }
    case "ToggleCollections":
      // Select on the switch, while the checklist is editable (Fire `onToggleCollections`).
      return editable(state)
        ? { ...state, phase: "Choosing", collections: !state.collections }
        : state;
    case "Done":
      return canFinish(state) ? { ...state, phase: "Saving" } : state;
    case "SaveFailed":
      return state.phase === "Saving"
        ? { ...state, phase: "SaveFailed" }
        : state;
    case "Retry":
      return state.phase === "LoadFailed" || state.phase === "NoLibraries"
        ? PICKER_START
        : state;
  }
}
