// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type { PickerPhase } from "../libraries/libraryPicker";
import type { StanPose } from "./stanArt";

// What Stan does and says at each step of setup: the Fire app's cue tables (feature/onboarding `StanCue.kt`, `welcome/WelcomeCue.kt`,
// `server/ServerCue.kt`, `signin/SignInCue.kt`, `launch/LaunchCue.kt`, `libraries/LibrariesCue.kt`, `libraries/SignedInCue.kt`,
// `firstsync/FirstSyncCue.kt`), with the words of its `stan_*` strings. A cue is a mood and a
// line; null is no bubble (Stan says nothing rather than something untrue). The phase names are Fire's; the screens that do not exist
// here yet (welcome, server, trust, first sync: #468 to #471) will pass theirs. Fire also has Dozing (asleep after a minute with no key),
// which is not here yet.

export type StanMood = "idle" | "busy" | "pleased" | "shrug" | "cheer";

export interface StanCue {
  readonly mood: StanMood;
  readonly line: string | null;
}

/** Fire has no still for Cheer (both arms up, bouncing) or Pleased (a hop): both draw the content pose here. */
export const POSE_OF_MOOD: Readonly<Record<StanMood, StanPose>> = {
  idle: "awake",
  busy: "tuning",
  pleased: "content",
  shrug: "lost",
  cheer: "content",
};

/** A phase that a dialog covers: Stan is not drawn over it, but stands by. */
export const standingBy: StanCue = { mood: "idle", line: null };

const cue = (mood: StanMood, line: string | null): StanCue => ({ mood, line });

const MORNING_FROM = 5;
const NOON = 12;
const EVENING_FROM = 17;

/** Welcome: the greeting by the hour of the day, 0 to 23 (Fire `welcomeCueFor`). */
export function welcomeCueFor(hourOfDay: number): StanCue {
  if (hourOfDay >= MORNING_FROM && hourOfDay < NOON) {
    return cue("idle", "MORNING! LET'S TUNE IN");
  }
  if (hourOfDay >= NOON && hourOfDay < EVENING_FROM) {
    return cue("idle", "AFTERNOON! LET'S TUNE IN");
  }
  return cue("idle", "EVENING! LET'S TUNE IN");
}

export type ServerPhase =
  | "Idle"
  | "Testing"
  | "Connected"
  | "Failed"
  | "InvalidInput"
  | "NotTrusted"
  | "ConfirmCleartext"
  | "TrustRequired";

export function serverCue(phase: ServerPhase): StanCue {
  switch (phase) {
    case "Idle":
      return cue("idle", "WHAT'S ON TONIGHT?");
    case "Testing":
      return cue("busy", "FIDDLING WITH THE AERIAL");
    case "Connected":
      return cue("pleased", "THERE IT IS!");
    case "Failed":
    case "InvalidInput":
    case "NotTrusted":
      return cue("shrug", "CAN'T PICK IT UP");
    case "ConfirmCleartext":
    case "TrustRequired":
      return standingBy;
  }
}

export type SignInPhase =
  | "Idle"
  | "SessionEnded"
  | "SigningIn"
  | "Failed"
  | "InvalidInput"
  | "QuickConnect"
  | "QuickConnectEnded"
  | "QuickConnectDisabled"
  | "SignedIn";

export function signInCue(phase: SignInPhase): StanCue {
  switch (phase) {
    case "Idle":
    case "SessionEnded":
      return cue("idle", "PUT YOUR FEET UP");
    case "SigningIn":
      return cue("busy", "ONE SEC…");
    case "Failed":
    case "InvalidInput":
    case "QuickConnectEnded":
      return cue("shrug", "DIDN'T TAKE. AGAIN?");
    case "QuickConnect":
      return cue("idle", "TAKE YOUR TIME");
    // "Again?" would be wrong when the server has Quick Connect off: a shrug, and the screen says why.
    case "QuickConnectDisabled":
      return cue("shrug", null);
    // The library picker opens next with the cheer and "YOU'RE IN!", so nothing is said twice.
    case "SignedIn":
      return cue("pleased", null);
  }
}

export type LaunchPhase = "Routing" | "Trusting" | "Unavailable" | "Trust";

/** The launch screen: no Stan while routing or trusting, and standing by under the trust question. */
export function launchCue(phase: LaunchPhase): StanCue | null {
  switch (phase) {
    case "Routing":
    case "Trusting":
      return null;
    case "Unavailable":
      return cue("shrug", "CAN'T FIND THE STATION");
    case "Trust":
      return standingBy;
  }
}

/** How long the picker cheers after its list first shows (Fire `LIBRARIES_CHEER_MS`). */
export const LIBRARIES_CHEER_MS = 2_000;

/** The library picker, by `libraryPicker.ts`'s phase; `justArrived` is the cheer of its first moments. */
export function librariesCue(
  phase: PickerPhase,
  justArrived: boolean,
): StanCue {
  switch (phase) {
    case "Choosing":
      return justArrived
        ? cue("cheer", "YOU'RE IN!")
        : cue("idle", "WHAT ARE WE SHOWING?");
    case "Loading":
    case "Saving":
      return cue("busy", "STAND BY…");
    case "LoadFailed":
    case "NoLibraries":
      return cue("shrug", "NOTHING ON THE SHELF");
    // The list is still on screen, so "nothing on the shelf" would be untrue: a shrug, and the screen says why.
    case "SaveFailed":
      return cue("shrug", null);
  }
}

export const signedInCue: StanCue = cue("idle", "STILL HERE");

export type FirstSyncPhase =
  "Starting" | "Syncing" | "WaitingForNetwork" | "Failed" | "Building" | "Done";

export function firstSyncCue(phase: FirstSyncPhase): StanCue {
  switch (phase) {
    case "Starting":
    case "Syncing":
      return cue("busy", "WARMING UP THE CHANNELS");
    case "WaitingForNetwork":
      return cue("shrug", "NO SIGNAL. STILL TRYING…");
    case "Failed":
      return cue("shrug", "BIT OF TROUBLE");
    // The library is in, the channels are not: Stan keeps working, and cheers only once they are.
    case "Building":
      return cue("busy", "BUILDING YOUR CHANNELS");
    case "Done":
      return cue("cheer", "WE'RE ON THE AIR!");
  }
}
