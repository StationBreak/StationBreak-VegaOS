import { formatClock } from "../guide/guideDetails";
import type { CardScene } from "../stan/stanMotion";

// The live screen's station cards, as the Fire app's `StanSpecs.kt` (v1.0.0) words them: a headline in capitals (two lines are two entries), a
// status, a grey detail, and what a screen reader is told. Copy is the Fire's `feature/live` strings, verbatim. No React or Vega imports.
// Not carried: the Fire's Building card (no such live state here: the first build is the first-sync screen).

export interface StationSpec {
  /** The Fire's scene (Standby tunes, OffAir sleeps, NoSignal shrugs, Trouble wobbles): his pose and how he moves. */
  readonly scene: CardScene;
  readonly headline: readonly string[];
  readonly status: string;
  readonly detail: string | null;
  /** What a screen reader is told when no banner is over the card; null when the banner says it all. */
  readonly spoken: string | null;
  /** What it is told when a banner is over the card (Fire `bannerShown`): the plain status. */
  readonly spokenUnderBanner: string | null;
}

const STAND_BY = ["PLEASE", "STAND BY"] as const;

/** The stand-by card while channel `number` tunes, with the programme's `title` when known (Fire `tuningSpec`). The banner speaks, so it does not. */
export function tuningSpec(number: number, title: string | null): StationSpec {
  const detail = title !== null && title.trim() !== "" ? title : null;
  return {
    scene: "standby",
    headline: STAND_BY,
    status: `TUNING CHANNEL ${number}`,
    detail,
    spoken: null,
    spokenUnderBanner: null,
  };
}

/** The stand-by card before any channel is chosen (Fire `startingSpec`). */
export const STARTING_SPEC: StationSpec = {
  scene: "standby",
  headline: STAND_BY,
  status: "WARMING UP",
  detail: null,
  spoken: "Please stand by. Warming up.",
  spokenUnderBanner: "Please stand by. Warming up.",
};

export const NO_CHANNELS_SPEC: StationSpec = {
  scene: "noSignal",
  headline: ["NOTHING ON", "THE AIR"],
  status: "NO CHANNELS YET",
  detail: "BACK, THEN MENU › CHANNELS",
  spoken:
    "No channels on the air yet. Press Back for the guide, then Menu, then Channels.",
  spokenUnderBanner:
    "No channels on the air yet. Press Back for the guide, then Menu, then Channels.",
};

/** None of this TV's libraries is on the server (Fire `noLibrariesSpec`, spec 26). The detail and speech differ from Fire's on purpose: there is no guide behind this screen (docs/divergences-from-reference.md). */
export const NO_LIBRARIES_SPEC: StationSpec = {
  scene: "noSignal",
  headline: ["NOTHING ON", "THE SHELF"],
  status: "NO LIBRARIES",
  detail: "PRESS OK TO CHOOSE LIBRARIES",
  spoken: "No libraries available. Press OK to choose libraries.",
  spokenUnderBanner: "No libraries available. Press OK to choose libraries.",
};

/** A show that is missing or will not play (Fire `difficultiesSpec`): in full when no banner is over it, the plain status when one is. */
export const TROUBLE_SPEC: StationSpec = {
  scene: "trouble",
  headline: ["WELL, THAT'S", "NOT RIGHT"],
  status: "TECHNICAL DIFFICULTIES",
  detail: "PLAYING SOMETHING ELSE SHORTLY",
  spoken: "Technical difficulties. Playing something else shortly.",
  spokenUnderBanner: "Technical difficulties.",
};

/** A programme that left the library (Fire `goneItem`: the ident card with `CardNote.NotInLibrary`), shown until its block ends. */
export const GONE_SPEC: StationSpec = {
  scene: "offAir",
  headline: ["GONE TO BED"],
  status: "OFF THE AIR",
  detail: "BACK WITH THE NEXT PROGRAMME",
  spoken: "Off the air. Back with the next programme.",
  spokenUnderBanner: "Off the air. Back with the next programme.",
};

/** The channel on left the lineup and its show has ended (Fire `CardNote.OffTheAir`): the card before the neighbour `number`. */
export function nowOnSpec(name: string, number: number): StationSpec {
  const spoken = `${name} is off the air. Now on ${number}.`;
  return {
    scene: "offAir",
    headline: ["GONE TO BED"],
    status: "OFF THE AIR",
    detail: `NOW ON ${number}`,
    spoken,
    spokenUnderBanner: spoken,
  };
}

/** The programme that follows a gap: the channel's name and when the programme starts (Fire's up-next `Banner.channelName` and `slotStartMs`). */
export interface Returns {
  readonly channelName: string;
  readonly startMs: number;
}

/** The ident card for a gap or a show that ended (Fire `offAirSpec`): without a programme coming up it has the status alone. */
export function offAirSpec(returns: Returns | null): StationSpec {
  const time = returns === null ? null : formatClock(returns.startMs);
  return {
    scene: "offAir",
    headline: ["GONE TO BED"],
    status: "OFF THE AIR",
    detail:
      returns === null
        ? null
        : `${returns.channelName} RETURNS AT ${time}`.toUpperCase(),
    spoken:
      returns === null
        ? "Off the air."
        : `Off the air. ${returns.channelName} returns at ${time}.`,
    spokenUnderBanner: "Off the air.",
  };
}
