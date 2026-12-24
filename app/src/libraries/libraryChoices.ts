// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type {
  Library,
  MediaServerError,
  ServerResult,
} from "@stationbreak/core";
import {
  libraryRows,
  wantedAs,
  type LibraryRow,
  type Notice,
  type PanelPhase,
} from "./libraryRows";
import { sessionLost } from "../session/errorText";

// What Settings, Libraries holds between and across visits (Fire `LibrariesSettingsViewModel`), apart from React so it can be tested
// without a renderer. A Select flips the focused row at once, kept as what the viewer wants for that row (`wanted`) and shown as
// saving or removing until it is stored. One change is out at a time; when it returns and presses are left that are not stored, the
// next change sends them all, so presses made meanwhile are coalesced, the last press of a row wins, and none is dropped. A change
// that did not go through puts its rows back as stored and says why. Keeping one library is checked on the press. The presses and the
// change out belong to this object, not to the visit: a change still out when the screen closes finishes, and the next visit shows its
// rows as still saving. Names and ticks only; nothing here is logged.

/** How a change ended. "Saved": stored and built (the panel says "Saved." once it is stored). "NotListed": the server shows none of the chosen libraries. "Failed": anything else. */
export type ChangeResult = "Saved" | "NotListed" | "Failed";

export interface ChoicesDeps {
  /** Asks the server for the libraries the signed-in user can pick from. */
  readonly list: () => Promise<ServerResult<readonly Library[]>>;
  /**
   * Stores `ticked` (never empty), says so with `onStored`, and builds the lineup from it. Unless it answers "Saved", `previous` (the
   * choice stored until now) is back in the store.
   */
  readonly change: (
    ticked: ReadonlySet<string>,
    previous: ReadonlySet<string> | null,
    onStored: () => void,
  ) => Promise<ChangeResult>;
  /** The listing says the session is no good any more. */
  readonly onSessionLost: (error: MediaServerError) => void;
}

/** What the screen shows; `focus` is the index of the focused row. */
export interface PanelState {
  readonly phase: PanelPhase;
  readonly rows: readonly LibraryRow[];
  readonly focus: number;
  readonly notice: Notice | null;
}

const CLOSED: PanelState = {
  phase: "Loading",
  rows: [],
  focus: 0,
  notice: null,
};

export class LibraryChoices {
  private readonly listeners = new Set<() => void>();
  private snapshot: PanelState = CLOSED;
  private visible = false;
  private generation = 0;

  // The visit.
  private phase: PanelPhase = "Loading";
  private listed: readonly Library[] = [];
  private focus = 0;
  private notice: Notice | null = null;
  private answered = false;
  // The row the last visit closed on, until this visit has its final rows (or the viewer moves); null once placed.
  private restoreFocus: string | null = null;

  // Across visits.
  private stored: ReadonlySet<string> | null = null;
  private wanted: ReadonlyMap<string, boolean> = new Map();
  private sending: ReadonlyMap<string, boolean> | null = null;
  // The change out whose choice is stored: its libraries are being read (Fire "Adding…").
  private reading: ReadonlyMap<string, boolean> | null = null;
  // The change out that has said "Saved.": its end does not say it again.
  private said: ReadonlyMap<string, boolean> | null = null;
  private lastListed: readonly Library[] | null = null;
  private readonly names = new Map<string, string>();
  private closedOn: string | null = null;
  private missedFailure = false;

  constructor(private readonly deps: ChoicesDeps) {}

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  readonly getState = (): PanelState => this.snapshot;

  /**
   * A clean visit over `stored`, the stored choice (null: none to show). Asks the server once; until it answers, a visit after a
   * listing shows that listing's rows and takes presses.
   */
  open(stored: ReadonlySet<string> | null): void {
    const generation = ++this.generation;
    const known = this.lastListed;
    // A change still out knows the choice better than the store does.
    if (this.sending === null) this.stored = stored;
    this.phase = known === null ? "Loading" : "Listed";
    this.listed = known ?? [];
    this.focus = 0;
    this.answered = false;
    this.restoreFocus = this.closedOn;
    this.notice = this.missedFailure ? "Failed" : null;
    this.missedFailure = false;
    this.visible = true;
    this.apply();
    this.deps.list().then(
      (result) => this.onListing(generation, result),
      () => this.onListing(generation, null),
    );
  }

  /** The screen has gone: nothing of this visit shows or lands. */
  close(): void {
    this.closedOn =
      this.rows()[this.focus]?.id ?? this.restoreFocus ?? this.closedOn;
    this.generation++;
    this.visible = false;
    this.snapshot = CLOSED;
    this.emit();
  }

  /** Focus to the row above or below, stopping at the first and the last. */
  move(up: boolean): void {
    // A move is the viewer's own choice, so the old row is no longer restored, but not while there are no rows to move over.
    if (this.phase !== "Loading") this.restoreFocus = null;
    this.focus += up ? -1 : 1;
    this.apply();
  }

  /**
   * Ticks or unticks the focused row at once, while the server's libraries are listed, and has it saved: now, or after the change
   * out. Unticking the last library of the stored choice is refused with its notice: a tick still being added does not count (Fire),
   * or its failure would leave nothing to send but an empty choice.
   */
  select(): void {
    const row = this.rows()[this.focus];
    const stored = this.stored;
    if (this.shownPhase() !== "Listed" || row === undefined || stored === null)
      return;
    const next = new Map(this.wanted).set(row.id, !row.ticked);
    const ticks = wantedAs(stored, next);
    if (![...stored].some((id) => ticks.has(id))) {
      this.notice = "LastLibrary";
      this.apply();
      return;
    }
    this.wanted = next;
    this.notice = null;
    if (this.sending === null) this.sendNext();
    this.apply();
  }

  private onListing(
    generation: number,
    result: ServerResult<readonly Library[]> | null,
  ): void {
    if (generation !== this.generation) return;
    if (result?.kind === "ok") {
      for (const l of result.value) this.names.set(l.id, l.name);
      this.lastListed = result.value;
      this.listed = result.value;
      this.phase = "Listed";
    } else {
      this.lastListed = null;
      this.phase = "Unavailable";
      if (result !== null && sessionLost(result.error)) {
        this.deps.onSessionLost(result.error);
      }
    }
    this.answered = true;
    this.apply();
  }

  // Sends what the viewer wants as one change, when a press is not stored yet; else none is out.
  private sendNext(): void {
    const stored = this.stored ?? new Set<string>();
    const presses = new Map(
      [...this.wanted].filter(([id, on]) => on !== stored.has(id)),
    );
    this.wanted = presses;
    if (presses.size === 0) {
      this.sending = null;
      return;
    }
    this.sending = presses;
    const onStored = () => {
      if (this.sending !== presses) return;
      this.reading = presses;
      // Fire says "Saved." once the choice is stored; the libraries are read behind it. Not with a later press still to send.
      if (
        this.notice === null &&
        [...this.wanted].every(([id, on]) => presses.get(id) === on)
      ) {
        this.notice = "Saved";
        this.said = presses;
      }
      this.apply();
    };
    this.deps.change(wantedAs(stored, presses), this.stored, onStored).then(
      (result) => this.settle(presses, result),
      () => this.settle(presses, "Failed"),
    );
  }

  // A change of `sent` returned `result`: its presses are stored or dropped, and the next is sent.
  private settle(
    sent: ReadonlyMap<string, boolean>,
    result: ChangeResult,
  ): void {
    if (result === "Saved") {
      this.stored = wantedAs(this.stored ?? new Set(), sent);
      // A press made again since the change was sent stays, to be sent next.
      this.wanted = new Map(
        [...this.wanted].filter(([id, on]) => sent.get(id) !== on),
      );
    } else {
      // Its rows go back as stored; a later press of another row is still sent.
      this.wanted = new Map([...this.wanted].filter(([id]) => !sent.has(id)));
      if (!this.visible && result === "Failed") this.missedFailure = true;
    }
    this.sendNext();
    if (result !== "Saved") this.notice = result;
    else if (
      this.sending === null &&
      this.notice === null &&
      this.said !== sent
    )
      this.notice = "Saved";
    this.apply();
  }

  // Listed with no stored choice is the read-only state of a server that could not be asked.
  private shownPhase(): PanelPhase {
    return this.phase === "Listed" && this.stored === null
      ? "Unavailable"
      : this.phase;
  }

  private rows(): readonly LibraryRow[] {
    // An untick the change out has stored is done, though its rebuild still runs (Fire: "Removing…" lasts only until stored).
    const gone = new Set(
      this.storedOfSending(false).filter((id) => !this.wanted.get(id)),
    );
    const left = <T>(entries: Iterable<T>, id: (entry: T) => string) =>
      [...entries].filter((entry) => !gone.has(id(entry)));
    return libraryRows({
      phase: this.shownPhase(),
      listed: this.listed,
      stored: this.stored && new Set(left(this.stored, (id) => id)),
      names: this.names,
      wanted: new Map(left(this.wanted, ([id]) => id)),
      sending: new Set(left(this.sending?.keys() ?? [], (id) => id)),
      adding: new Set(this.storedOfSending(true)),
    });
  }

  // The ticks (`ticked`) or unticks the change out has stored.
  private storedOfSending(ticked: boolean): readonly string[] {
    const read = this.reading === this.sending ? this.reading : null;
    return [...(read ?? [])].flatMap(([id, on]) => (on === ticked ? [id] : []));
  }

  // The focus is kept on a row. A visit starts on the row the last one closed on, when it is still shown: placed as soon as the rows
  // show and again when the visit's own listing answers, which may have left it out. Not while the rows are still loading.
  private apply(): void {
    const id = this.restoreFocus;
    if (id !== null && this.phase !== "Loading") {
      const at = this.rows().findIndex((r) => r.id === id);
      this.focus = Math.max(at, 0);
      this.restoreFocus = at >= 0 && !this.answered ? id : null;
    }
    const rows = this.rows();
    this.focus = Math.min(
      Math.max(this.focus, 0),
      Math.max(rows.length - 1, 0),
    );
    if (!this.visible) return;
    this.snapshot = {
      phase: this.shownPhase(),
      rows,
      focus: this.focus,
      notice: this.notice,
    };
    this.emit();
  }

  private emit(): void {
    for (const l of [...this.listeners]) l();
  }
}
