import {
  Codecs,
  flagsOf,
  LanguageCodes,
  TrackCarry,
  type ItemId,
  type MediaSource,
  type MediaSourceId,
  type Session,
  type SubtitleCarry,
  type TrackPickerChoice,
} from "@stationbreak/core";

// THE VIEWER'S CHOICE FOR THE PROGRAMME ON AIR (#88): what a picker row chosen means for what plays and what comes next.
// Pure functions over core's model, used by `ServerPlaybackSource`; nothing here reads a store, a clock or the network.

/**
 * What the viewer chose for the programme on air: the exact version, audio track and subtitle, for the next describe of
 * this item. It belongs to one session, one item and one version, and ends with any of them: the next programme gets the
 * carried language, not the track. A choice with no track in it is a version choice.
 */
export interface ProgrammeChoice {
  readonly item: ItemId;
  readonly session: Session;
  readonly sourceId: MediaSourceId;
  readonly audioIndex?: number;
  readonly subtitle?: SubtitleCarry;
}

/**
 * Whether two sessions are the same sign-in, by what identifies one (the server, the user and the token), not by object
 * identity: a holder that hands out an equal copy of the session is the same session, and a new sign-in (another token)
 * or another user is not. The source's own describe and stop checks keep comparing by identity, as the holder keeps one
 * object; the choice code compares by these fields so a copy cannot be mistaken for a different session.
 */
export function sameSession(a: Session, b: Session): boolean {
  return (
    a.server.id.value === b.server.id.value &&
    a.userId.value === b.userId.value &&
    a.token.equals(b.token)
  );
}

/** What the carried tracks become once a choice for this programme is laid over them. */
export interface ChosenTracks {
  readonly tracks: ReturnType<typeof TrackCarry.tracksFor>;
  /** True when the subtitle is the viewer's choice for this programme, not the carried one. */
  readonly subtitleChosen: boolean;
}

/**
 * `carried` with the viewer's choice for this programme laid over it (`chosen` is one that belongs to `source`): the
 * exact audio track and subtitle, where the version has them. A choice naming a stream the version lacks is ignored.
 */
export function withChoice(
  carried: ReturnType<typeof TrackCarry.tracksFor>,
  chosen: Pick<ProgrammeChoice, "audioIndex" | "subtitle"> | null,
  source: MediaSource,
): ChosenTracks {
  const has = (kind: "AUDIO" | "SUBTITLE", index: number): boolean =>
    source.streams.some((s) => s.kind === kind && s.index === index);
  const audioIndex =
    chosen?.audioIndex !== undefined && has("AUDIO", chosen.audioIndex)
      ? chosen.audioIndex
      : carried.audioIndex;
  const wanted = chosen?.subtitle;
  const usable =
    wanted !== undefined &&
    (wanted.kind !== "track" || has("SUBTITLE", wanted.index));
  return {
    tracks: { audioIndex, subtitles: usable ? wanted : carried.subtitles },
    subtitleChosen: usable,
  };
}

/** The subtitle stream index that shows under `carried` in `source`, or null for none. */
export function shownIndex(
  carried: SubtitleCarry,
  source: MediaSource,
): number | null {
  const wanted =
    carried.kind === "track"
      ? carried.index
      : carried.kind === "serverDefault"
        ? source.defaultSubtitleIndex
        : null;
  return source.streams.some((s) => s.kind === "SUBTITLE" && s.index === wanted)
    ? wanted
    : null;
}

/**
 * Whether a choice from the pickers is for what plays now: `stale` when it names another version, a stream this version
 * does not have or of another kind, or a version the item did not offer; `unchanged` when it is what already plays;
 * `go` otherwise.
 */
export function judge(
  choice: TrackPickerChoice,
  now: Effective,
): "go" | "stale" | "unchanged" {
  const here = now.source;
  const has = (kind: "AUDIO" | "SUBTITLE", index: number): boolean =>
    here.streams.some((s) => s.kind === kind && s.index === index);
  // After a version choice the tracks are not known until it plays (they come from what is carried): nothing is
  // "unchanged" then.
  const same = (unchanged: boolean): "go" | "unchanged" =>
    unchanged && !now.uncertain ? "unchanged" : "go";
  switch (choice.kind) {
    case "audio":
      if (choice.sourceId.value !== here.id.value) return "stale";
      if (!has("AUDIO", choice.index)) return "stale";
      return same(choice.index === (now.audioIndex ?? here.defaultAudioIndex));
    case "subtitle":
      if (choice.sourceId.value !== here.id.value) return "stale";
      if (!has("SUBTITLE", choice.index)) return "stale";
      return same(choice.index === shownIndex(now.subtitle, here));
    case "subtitleOff":
      return same(
        shownIndex(now.subtitle, here) === null &&
          now.subtitle.kind !== "serverDefault",
      );
    case "subtitleServerDefault":
      return same(now.subtitle.kind === "serverDefault");
    case "version":
      if (!now.sources.some((s) => s.id.value === choice.sourceId.value)) {
        return "stale";
      }
      return choice.sourceId.value === here.id.value ? "unchanged" : "go";
  }
}

/** What plays now, as far as a choice is concerned: the versions, the one playing and its audio and subtitle. */
export interface PlayingProgramme {
  readonly sources: readonly MediaSource[];
  readonly source: MediaSource;
  readonly audioIndex: number | null;
  readonly subtitle: SubtitleCarry;
}

/** What the programme on air is, with the viewer's earlier choice not yet played laid over it. */
export interface Effective {
  readonly sources: readonly MediaSource[];
  readonly source: MediaSource;
  readonly audioIndex: number | null;
  readonly subtitle: SubtitleCarry;
  /** True when a version choice is pending: its tracks come from what is carried, so they are not known here. */
  readonly uncertain: boolean;
}

export function effectiveOf(
  now: PlayingProgramme,
  own: Pick<ProgrammeChoice, "sourceId" | "audioIndex" | "subtitle"> | null,
): Effective {
  if (own === null) return { ...now, uncertain: false };
  const source =
    now.sources.find((s) => s.id.value === own.sourceId.value) ?? now.source;
  if (source.id.value !== now.source.id.value) {
    return {
      sources: now.sources,
      source,
      audioIndex: own.audioIndex ?? null,
      subtitle: own.subtitle ?? { kind: "serverDefault" },
      uncertain: true,
    };
  }
  return {
    sources: now.sources,
    source,
    audioIndex: own.audioIndex ?? now.audioIndex,
    subtitle: own.subtitle ?? now.subtitle,
    // A choice with no track in it is a version choice (perhaps back to the version that played): the tracks come from what
    // is carried when it plays, so they are not known here.
    uncertain: own.audioIndex === undefined && own.subtitle === undefined,
  };
}

/**
 * `choice` with the facts a keep depends on read from the stream it names in `source`: its language, whether it is text and
 * whether it is for the hard of hearing. The caller's values for those are not trusted. (`judge` has already found the
 * stream.)
 */
export function exactChoice(
  choice: TrackPickerChoice,
  source: MediaSource,
): TrackPickerChoice {
  if (choice.kind !== "audio" && choice.kind !== "subtitle") return choice;
  const stream = source.streams.find((s) => s.index === choice.index);
  if (stream === undefined) return choice;
  const language = LanguageCodes.canonical(stream.language);
  if (choice.kind === "audio") return { ...choice, language };
  return {
    ...choice,
    language,
    hearingImpaired: flagsOf(stream).sdh,
    text: Codecs.isTextSubtitle(stream.codec),
  };
}

/** The programme's choice with `choice` added: a version choice names no track, so it drops the track ones. */
export function choiceOf(
  choice: TrackPickerChoice,
  base: ProgrammeChoice,
): ProgrammeChoice {
  switch (choice.kind) {
    case "audio":
      return { ...base, audioIndex: choice.index };
    case "subtitle":
      return { ...base, subtitle: { kind: "track", index: choice.index } };
    case "subtitleOff":
      return { ...base, subtitle: { kind: "off" } };
    case "subtitleServerDefault":
      return { ...base, subtitle: { kind: "serverDefault" } };
    case "version":
      return {
        item: base.item,
        session: base.session,
        sourceId: choice.sourceId,
      };
  }
}
