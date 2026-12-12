// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The cue table against Fire's (feature/onboarding StanCuesTest.kt and the `stan_*` strings): each step's mood and words.

import {
  firstSyncCue,
  launchCue,
  librariesCue,
  POSE_OF_MOOD,
  serverCue,
  signedInCue,
  signInCue,
  standingBy,
  welcomeCueFor,
  type FirstSyncPhase,
  type ServerPhase,
  type SignInPhase,
  type StanCue,
  type StanMood,
} from "./stanCues";
import type { PickerPhase } from "../libraries/libraryPicker";

const cue = (mood: StanMood, line: string | null): StanCue => ({ mood, line });

describe("Stan's cues", () => {
  it("greets by the hour of the day", () => {
    const expected: Record<number, string> = {
      0: "EVENING! LET'S TUNE IN",
      4: "EVENING! LET'S TUNE IN",
      5: "MORNING! LET'S TUNE IN",
      11: "MORNING! LET'S TUNE IN",
      12: "AFTERNOON! LET'S TUNE IN",
      16: "AFTERNOON! LET'S TUNE IN",
      17: "EVENING! LET'S TUNE IN",
      23: "EVENING! LET'S TUNE IN",
    };
    for (const [hour, line] of Object.entries(expected)) {
      expect(welcomeCueFor(Number(hour))).toEqual(cue("idle", line));
    }
  });

  it("follows the server step", () => {
    const expected: Record<ServerPhase, StanCue> = {
      Idle: cue("idle", "WHAT'S ON TONIGHT?"),
      Testing: cue("busy", "FIDDLING WITH THE AERIAL"),
      Connected: cue("pleased", "THERE IT IS!"),
      Failed: cue("shrug", "CAN'T PICK IT UP"),
      InvalidInput: cue("shrug", "CAN'T PICK IT UP"),
      NotTrusted: cue("shrug", "CAN'T PICK IT UP"),
      ConfirmCleartext: standingBy,
      TrustRequired: standingBy,
    };
    for (const [phase, want] of Object.entries(expected)) {
      expect(serverCue(phase as ServerPhase)).toEqual(want);
    }
  });

  it("follows the sign-in step", () => {
    const failed = cue("shrug", "DIDN'T TAKE. AGAIN?");
    const expected: Record<SignInPhase, StanCue> = {
      Idle: cue("idle", "PUT YOUR FEET UP"),
      SessionEnded: cue("idle", "PUT YOUR FEET UP"),
      SigningIn: cue("busy", "ONE SEC…"),
      Failed: failed,
      InvalidInput: failed,
      QuickConnectEnded: failed,
      QuickConnect: cue("idle", "TAKE YOUR TIME"),
      // No line for these: Stan says nothing untrue.
      QuickConnectDisabled: cue("shrug", null),
      SignedIn: cue("pleased", null),
    };
    for (const [phase, want] of Object.entries(expected)) {
      expect(signInCue(phase as SignInPhase)).toEqual(want);
    }
  });

  it("shows Stan on the launch screen only with something to say", () => {
    expect(launchCue("Routing")).toBeNull();
    expect(launchCue("Trusting")).toBeNull();
    expect(launchCue("Unavailable")).toEqual(
      cue("shrug", "CAN'T FIND THE STATION"),
    );
    expect(launchCue("Trust")).toEqual(standingBy);
    expect(standingBy).toEqual(cue("idle", null));
  });

  it("cheers as the picker opens, then asks what to show", () => {
    expect(librariesCue("Choosing", true)).toEqual(cue("cheer", "YOU'RE IN!"));
    expect(librariesCue("Choosing", false)).toEqual(
      cue("idle", "WHAT ARE WE SHOWING?"),
    );
  });

  it("follows the rest of the picker's phases, arrived or not", () => {
    const busy = cue("busy", "STAND BY…");
    const empty = cue("shrug", "NOTHING ON THE SHELF");
    const expected: Record<Exclude<PickerPhase, "Choosing">, StanCue> = {
      Loading: busy,
      Saving: busy,
      LoadFailed: empty,
      NoLibraries: empty,
      // The list is on screen, so "nothing on the shelf" would be untrue.
      SaveFailed: cue("shrug", null),
    };
    for (const [phase, want] of Object.entries(expected)) {
      for (const arrived of [false, true]) {
        expect(librariesCue(phase as PickerPhase, arrived)).toEqual(want);
      }
    }
  });

  it("is still here once signed in", () => {
    expect(signedInCue).toEqual(cue("idle", "STILL HERE"));
  });

  it("works the aerial on the first sync, then cheers on the air", () => {
    const busy = cue("busy", "WARMING UP THE CHANNELS");
    const expected: Record<FirstSyncPhase, StanCue> = {
      Starting: busy,
      Syncing: busy,
      WaitingForNetwork: cue("shrug", "NO SIGNAL. STILL TRYING…"),
      Failed: cue("shrug", "BIT OF TROUBLE"),
      Building: cue("busy", "BUILDING YOUR CHANNELS"),
      Done: cue("cheer", "WE'RE ON THE AIR!"),
    };
    for (const [phase, want] of Object.entries(expected)) {
      expect(firstSyncCue(phase as FirstSyncPhase)).toEqual(want);
    }
  });

  it("draws each mood in Fire's pose", () => {
    expect(POSE_OF_MOOD).toEqual({
      idle: "awake",
      busy: "tuning",
      pleased: "content",
      shrug: "lost",
      cheer: "content",
    });
  });
});
