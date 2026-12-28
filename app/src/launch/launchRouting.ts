// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// Launch routing (the Fire app's `LaunchRouter`): which screen a launch, a restore, a stored library choice, a refused session or a
// sign-out leads to. Pure: `routeLaunch` reads the screen and one event and says what to show; `useLaunchRouting` does the I/O and
// applies it. The screens of the lineup itself (loading, failed, live TV) are the App's.

import type { MediaServerError } from "@stationbreak/core";
import type { ServerAddress } from "@stationbreak/core";
import type { SetupStart } from "../setup";
import type { LineupResult, LoadProgress } from "../data";
import type { LineupKind } from "../leave";
import type { StoredSelection } from "../libraries";
import { refusalText } from "../session/errorText";
import type { RestoreResult } from "../session/sessionService";

export type Screen =
  | {
      readonly kind: "signin";
      readonly start?: SetupStart;
      /** Switch user only: see `SetupFlowProps.accepted`. Held in memory, never stored. */
      readonly accepted?: ServerAddress;
    }
  // The library picker (the Fire app's Libraries screen): shown when a held session has no stored selection. The held session is
  // the holder's; the screens below carry none.
  | { readonly kind: "libraries" }
  // "Signed in as" (the Fire app's SignedInRoute): Back from the first-run or sign-in picker. Continue and Back return to the picker; only
  // Switch user signs out. Not reached from the Settings row's Libraries panel (`view: "libraries"`), whose Back is live TV, as in Fire.
  | { readonly kind: "signedIn" }
  // A stored selection whose libraries are all gone from the server: nothing was loaded, the choice is kept.
  // `noneListed`: the server lists no library at all (not "the ones you chose are gone").
  | { readonly kind: "selectionGone"; readonly noneListed: boolean }
  // The store failed when the stored choice was read: Retry reads it again (never wide defaults over a choice it could not read).
  | { readonly kind: "selectionUnreadable" }
  // The stored server could not be asked at launch (the Fire app's `LaunchPhase.Unavailable`): the session is kept, Retry
  // asks again, Change server goes to sign-in with the address filled in.
  | { readonly kind: "unavailable"; readonly error: MediaServerError }
  | {
      readonly kind: "loading";
      readonly progress: LoadProgress | null;
      /** Text in place of the load's own, while a stored session is being restored at launch. */
      readonly label?: string;
      /** The first load of a signed-in server's library (not a rebuild behind live TV): the first-sync screen, as on Fire. */
      readonly firstSync?: boolean;
    }
  // The first sync's cheer ("Your library is ready"), then `then`: the screen the finished load would have shown.
  | { readonly kind: "cheer"; readonly then: Screen }
  // `results` is the timings screen, reachable in debug builds only; otherwise a loaded lineup shows the live screen.
  | {
      readonly kind: "channels";
      readonly run: LineupResult;
      // `manage` is the Channels screen (#89), opened from the guide's menu row. `libraries` is Settings, Libraries (a panel over live
      // TV, in the same slot): `stored` is the choice it opened over (null: none to show).
      readonly view: "live" | "results" | "manage" | "libraries";
      readonly stored?: ReadonlySet<string> | null;
      /** With `manage`: the channel whose properties sheet it opens on alone, from the guide's About (#504). */
      readonly about?: string;
      /** With `manage`: the number of the channel the live screen is on, which the list opens on. */
      readonly playing?: number;
      /** The channel the live screen tunes first: Watch after a change that needs a new screen. */
      readonly startChannel?: number | null;
      /** Watch with nothing changed: the live screen under the Channels screen tunes this in place (#729). */
      readonly tune?: { readonly number: number };
      /**
       * Names the live screen while a refreshed lineup replaces `run` under it (`refreshBehind`): the screen keeps playing, where a new
       * `nowMs` would make it a new screen.
       */
      readonly liveKey?: string;
    }
  // `source` is what failed, so Back knows whether a session is still held.
  | {
      readonly kind: "failed";
      readonly message: string;
      /** The details line under the message (a first sync's failure: Fire's error table has one for every error). */
      readonly details?: string;
      readonly source: LineupKind;
      /** Loads the same lineup again; only for a server load whose session is still held (never after a refused or foreign token). */
      readonly retry?: () => void;
      /** The failed load was a first sync: Fire's "Your library isn't ready yet" shows in place of the plain failed screen. */
      readonly firstSync?: boolean;
    };

/** The first screen: a stored session is being restored (issue #60). One object, so the App can tell it is still up. */
export const RESTORING = {
  kind: "loading",
  progress: null,
  // The Fire app's launch line (`launch_checking`).
  label: "Checking your server…",
} as const;

export type LaunchEvent =
  /** The launch's restore settled with something other than a held session. */
  | {
      readonly kind: "restored";
      readonly result: Exclude<RestoreResult, { readonly kind: "held" }>;
    }
  /** The restore rejected (it never does): the launch is not left on "Checking your server…". */
  | { readonly kind: "restoreFailed" }
  /** The stored library choice of the held session was read. */
  | { readonly kind: "selectionRead"; readonly stored: StoredSelection }
  /** The server refused the held session (a listing said so): signed out, and sign-in says why. */
  | { readonly kind: "sessionLost"; readonly error: MediaServerError }
  /** The holder was cleared (a sign-out, or an expired token). */
  | { readonly kind: "cleared" }
  /** Change server on the unavailable screen: sign-in at the server step, with no old notice. */
  | { readonly kind: "changeServer" };

/** What an event changes. A field that is absent changes nothing. */
export interface LaunchStep {
  readonly screen?: Screen;
  /** The sign-in screen's notice; `null` clears it. */
  readonly notice?: string | null;
  /** The libraries chosen for the held session: build the lineup from them (the screen stays as it is until the load shows its own). */
  readonly begin?: ReadonlySet<string>;
}

const SERVER_STEP: Screen = { kind: "signin", start: "serverScreen" };
const NO_CHANGE: LaunchStep = {};

/** The screen, and the notice, `event` leads to from `screen`. */
export function routeLaunch(screen: Screen, event: LaunchEvent): LaunchStep {
  switch (event.kind) {
    case "restored": {
      // Nothing moved the screen on while the server was being asked (a sign-in, the demo data).
      if (screen !== RESTORING) return NO_CHANGE;
      const { result } = event;
      if (result.kind === "unavailable") {
        return { screen: { kind: "unavailable", error: result.error } };
      }
      return result.kind === "refused"
        ? { screen: { kind: "signin" }, notice: refusalText(result.error) }
        : { screen: { kind: "signin" } };
    }
    case "restoreFailed":
      return screen === RESTORING ? { screen: { kind: "signin" } } : NO_CHANGE;
    case "selectionRead":
      switch (event.stored.kind) {
        case "chosen":
          return { begin: event.stored.ids };
        case "unreadable":
          return { screen: { kind: "selectionUnreadable" } };
        // Nothing stored (or no store at all: the picker each launch).
        case "none":
        case "noStore":
          return { screen: { kind: "libraries" } };
        default:
          return assertNever(event.stored);
      }
    case "sessionLost":
      return {
        screen: { kind: "signin" },
        notice: refusalText(event.error),
      };
    case "cleared":
      // A session that ends while watching opens sign-in for the stored server (Fire: back to its launch route). A sign-out
      // the viewer asked for says where it goes itself, after this.
      return {
        screen:
          screen.kind === "channels"
            ? { kind: "signin", start: "launch" }
            : SERVER_STEP,
      };
    case "changeServer":
      return { screen: SERVER_STEP, notice: null };
    default:
      return assertNever(event);
  }
}

function assertNever(_value: never): never {
  throw new Error("unhandled launch event");
}
