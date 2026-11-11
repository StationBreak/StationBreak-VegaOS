// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import {
  failure,
  ok,
  type ItemDetails,
  type ServerResult,
} from "@stationbreak/core";

import { runtimeOf } from "./itemWire";
import { genres, overview } from "./serverText";

const NOT_JELLYFIN = { kind: "NotJellyfin", causes: [] } as const;
const INT32_MIN = -(2 ** 31);
const INT32_MAX = 2 ** 31 - 1;

/**
 * `GET Items/{id}?fields=Overview,Genres` as the model's details. Only four fields are read, so nothing else can fail
 * the answer; each that is present must have its type (`Overview` text, `ProductionYear` an Int32, `Genres` an array of
 * text, `RunTimeTicks` a whole number) or the answer fails as `NotJellyfin` with no server text. The overview and the
 * genres are untrusted text: they come out through the sanitizer (`./serverText`) before they cross the port. A runtime
 * past 2^53 ticks, or not positive, is no runtime.
 */
export function decodeItemDetails(text: string): ServerResult<ItemDetails> {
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
  });
}
