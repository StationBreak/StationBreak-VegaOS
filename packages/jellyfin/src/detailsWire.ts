// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import {
  failure,
  itemId as makeItemId,
  ok,
  type ItemDetails,
  type ItemId,
  type ItemLogo,
  type MediaSummary,
  type ServerResult,
} from "@stationbreak/core";

import { runtimeOf } from "./itemWire";
import { genres, overview, rating } from "./serverText";

const NOT_JELLYFIN = { kind: "NotJellyfin", causes: [] } as const;
const INT32_MIN = -(2 ** 31);
const INT32_MAX = 2 ** 31 - 1;

/**
 * `GET Items/{id}?fields=Overview,Genres,MediaSources` as the model's details. Only the fields below are read, so nothing else
 * can fail the answer. The four the Fire's panel always had: each that is present must have its type (`Overview` text, `ProductionYear` an Int32, `Genres` an array of
 * text, `RunTimeTicks` a whole number) or the answer fails as `NotJellyfin` with no server text. The overview and the
 * genres are untrusted text: they come out through the sanitizer (`./serverText`) before they cross the port. A runtime
 * past 2^53 ticks, or not positive, is no runtime. The fields a server could word oddly (the rating, the two scores and the tracks'
 * numbers) are read as they come and made sense of here, as the Fire's `ItemDetailsMapper` does: one odd value drops that detail and never
 * the whole answer.
 */
export function decodeItemDetails(
  text: string,
  item: ItemId,
): ServerResult<ItemDetails> {
  let root: unknown;
  try {
    root = JSON.parse(text) as unknown;
  } catch {
    return failure(NOT_JELLYFIN);
  }
  if (root === null || typeof root !== "object" || Array.isArray(root)) {
    return failure(NOT_JELLYFIN);
  }
  const fields = root as Record<string, unknown>;

  const rawOverview = fields["Overview"];
  if (
    rawOverview !== undefined &&
    rawOverview !== null &&
    typeof rawOverview !== "string"
  ) {
    return failure(NOT_JELLYFIN);
  }

  const year = fields["ProductionYear"];
  if (year !== undefined && year !== null) {
    if (
      typeof year !== "number" ||
      !Number.isInteger(year) ||
      year < INT32_MIN ||
      year > INT32_MAX
    ) {
      return failure(NOT_JELLYFIN);
    }
  }

  const rawGenres = fields["Genres"];
  const genreList: string[] = [];
  if (rawGenres !== undefined && rawGenres !== null) {
    if (!Array.isArray(rawGenres)) return failure(NOT_JELLYFIN);
    for (const entry of rawGenres) {
      if (typeof entry !== "string") return failure(NOT_JELLYFIN);
      genreList.push(entry);
    }
  }

  const ticks = fields["RunTimeTicks"];
  let runtime: bigint | null = null;
  if (ticks !== undefined && ticks !== null) {
    if (typeof ticks !== "number" || !Number.isInteger(ticks)) {
      return failure(NOT_JELLYFIN);
    }
    runtime = ticks > Number.MAX_SAFE_INTEGER ? null : runtimeOf(ticks);
  }

  return ok({
    overview: typeof rawOverview === "string" ? overview(rawOverview) : null,
    productionYear: typeof year === "number" ? year : null,
    genres: genres(genreList),
    runtime,
    officialRating: rating(
      typeof fields["OfficialRating"] === "string"
        ? fields["OfficialRating"]
        : null,
    ),
    criticRating: criticOf(fields["CriticRating"]),
    communityRating: score(fields["CommunityRating"], COMMUNITY_MAX),
    media: mediaOf(fields["MediaSources"]),
    logo: logoOf(fields, item),
  });
}

const CRITIC_MAX = 100;
const COMMUNITY_MAX = 10;

// A number from 0 to `max`, or null: a score outside that, or not a number, is not shown.
function score(value: unknown, max: number): number | null {
  return typeof value === "number" &&
    Number.isFinite(value) &&
    value >= 0 &&
    value <= max
    ? value
    : null;
}

// The critics' score as a whole number (rounded half up, as Kotlin's roundToInt).
function criticOf(value: unknown): number | null {
  const n = score(value, CRITIC_MAX);
  return n === null ? null : Math.floor(n + 0.5);
}

// A whole number above zero, or null.
function whole(value: unknown): number | null {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value > 0 &&
    value <= INT32_MAX
    ? value
    : null;
}

const isKind = (
  stream: unknown,
  kind: string,
): stream is Record<string, unknown> =>
  stream !== null &&
  typeof stream === "object" &&
  typeof (stream as Record<string, unknown>)["Type"] === "string" &&
  ((stream as Record<string, unknown>)["Type"] as string).toLowerCase() ===
    kind.toLowerCase();

// The first media source's tracks: the first picture, the audio the player would pick (the one marked default, else the first), and any
// subtitles. No tracks at all is no summary.
function mediaOf(sources: unknown): MediaSummary | null {
  if (!Array.isArray(sources) || sources.length === 0) return null;
  const first: unknown = sources[0];
  if (first === null || typeof first !== "object") return null;
  const streams = (first as Record<string, unknown>)["MediaStreams"];
  if (!Array.isArray(streams)) return null;
  const video = streams.find((s) => isKind(s, "Video")) as
    Record<string, unknown> | undefined;
  const audio = streams.filter((s) => isKind(s, "Audio"));
  const chosen = audio.find((s) => s["IsDefault"] === true) ?? audio[0];
  return {
    videoWidth: whole(video?.["Width"]),
    videoHeight: whole(video?.["Height"]),
    audioChannels: whole(chosen?.["Channels"]),
    hasSubtitles: streams.some((s) => isKind(s, "Subtitle")),
  };
}

const TAG = /^[A-Za-z0-9_-]{1,64}$/;

// The item's own logo, else the nearest parent's (an episode has its series'). A blank or unsafe id or tag is no logo.
function logoOf(
  fields: Record<string, unknown>,
  item: ItemId,
): ItemLogo | null {
  const tags = fields["ImageTags"];
  const own =
    tags !== null && typeof tags === "object" && !Array.isArray(tags)
      ? (tags as Record<string, unknown>)["Logo"]
      : undefined;
  const parent = fields["ParentLogoItemId"];
  const parentTag = fields["ParentLogoImageTag"];
  try {
    if (typeof own === "string") return safe(item, own);
    if (typeof parent === "string" && typeof parentTag === "string") {
      return safe(makeItemId(parent), parentTag);
    }
  } catch {
    return null;
  }
  return null;
}

function safe(owner: ItemId, tag: string): ItemLogo | null {
  return TAG.test(tag) ? { owner, tag } : null;
}
