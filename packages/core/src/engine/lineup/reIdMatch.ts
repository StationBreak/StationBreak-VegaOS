// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
// The conservative match of an item that left the library and came back under a new id (spec 26; Fire's `ReIdMatch`).
// For each gone item the first rule that finds a candidate of the same kind decides: a shared identity id; an episode's
// series, season and number; a film's name and year. Exactly one candidate, not contradicted by an identity id and of
// about the same runtime, is the match; anything else is none. Never logs a name or an id.
import { isBlank } from "../../model/kotlinText";
import { foldNameAscii } from "../../model/nameFold";
import type {
  CanonicalId,
  RuleItem,
  RuleSeries,
  RuleSnapshot,
} from "../../model/types";
import { PROVIDER_ID_KEYS_ENGINE } from "../providerIdKeys";

const MIN_TOLERANCE_MS = 2n * 60_000n;
const TOLERANCE_PERCENT = 2n;

type ProviderIds = ReadonlyMap<string, string>;

const identity = (ids: ProviderIds | undefined): [string, string][] =>
  [...(ids ?? [])].filter(([key]) => PROVIDER_ID_KEYS_ENGINE.has(key));

const conflicts = (a: ProviderIds | undefined, b: ProviderIds | undefined) =>
  identity(a).some(([key, value]) => (b?.get(key) ?? value) !== value);

const sharesIdentity = (
  a: ProviderIds | undefined,
  b: ProviderIds | undefined,
) =>
  identity(a).some(([key, value]) => b?.get(key) === value) && !conflicts(a, b);

function push<T>(map: Map<string, T[]>, key: string, value: T): void {
  const list = map.get(key);
  if (list === undefined) map.set(key, [value]);
  else list.push(value);
}

const pairKey = (...parts: (string | number)[]) => JSON.stringify(parts);

const foldedName = (row: { readonly name: string | null }) =>
  foldNameAscii(row.name ?? "");

const episodeKey = (row: RuleItem, seriesId = row.item.seriesId) => {
  const { kind, seasonNumber, episodeNumber } = row.item;
  return kind === "Episode" &&
    seriesId !== null &&
    seasonNumber !== null &&
    episodeNumber !== null
    ? pairKey(seriesId, seasonNumber, episodeNumber)
    : null;
};

const filmKey = (row: RuleItem) => {
  const year = row.item.productionYear;
  return row.item.kind === "Movie" && year !== null && !isBlank(foldedName(row))
    ? pairKey(foldedName(row), year)
    : null;
};

/**
 * The live series a gone one came back as, or undefined: the only one sharing an identity id, and only when none does,
 * the only one of its name that no identity id contradicts.
 */
function movedSeries(live: ReadonlyMap<CanonicalId, RuleSeries>) {
  const byId = new Map<string, RuleSeries[]>();
  const byName = new Map<string, RuleSeries[]>();
  for (const series of live.values()) {
    for (const [key, value] of identity(series.providerIds)) {
      push(byId, pairKey(key, value), series);
    }
    push(byName, foldedName(series), series);
  }
  return (gone: RuleSeries): CanonicalId | undefined => {
    const sharing = new Set(
      identity(gone.providerIds)
        .flatMap(([key, value]) => byId.get(pairKey(key, value)) ?? [])
        .filter((s) => sharesIdentity(gone.providerIds, s.providerIds)),
    );
    if (sharing.size > 0) {
      return sharing.size === 1 ? [...sharing][0]!.id : undefined;
    }
    const name = foldedName(gone);
    if (isBlank(name)) return undefined;
    const named = byName.get(name) ?? [];
    const clean = named.filter(
      (s) => !conflicts(gone.providerIds, s.providerIds),
    );
    // A contradicted series beside others of the name: which is it cannot be told.
    if (named.length > 1 && clean.length < named.length) return undefined;
    return clean.length === 1 ? clean[0]!.id : undefined;
  };
}

// |runtime - gone runtime| <= max(2 min, 2% of the gone runtime).
function withinRuntime(gone: RuleItem, candidate: RuleItem): boolean {
  const was = gone.item.runtimeMs;
  const now = candidate.item.runtimeMs;
  const percent = (was * TOLERANCE_PERCENT) / 100n;
  const tolerance = percent > MIN_TOLERANCE_MS ? percent : MIN_TOLERANCE_MS;
  return (now > was ? now - was : was - now) <= tolerance;
}

/** Where each item of `before` named in `gone` came back in `after`, one to one; an item with no certain match is absent. */
export function reIdMatch(
  before: RuleSnapshot,
  after: RuleSnapshot,
  gone: ReadonlySet<CanonicalId>,
): ReadonlyMap<CanonicalId, CanonicalId> {
  const byId = new Map<string, RuleItem[]>();
  const byEpisode = new Map<string, RuleItem[]>();
  const byFilm = new Map<string, RuleItem[]>();
  for (const row of after.items) {
    for (const [key, value] of identity(row.providerIds)) {
      push(byId, pairKey(row.item.kind, key, value), row);
    }
    const episode = episodeKey(row);
    if (episode !== null) push(byEpisode, episode, row);
    const film = filmKey(row);
    if (film !== null) push(byFilm, film, row);
  }
  const moved = movedSeries(after.series);

  // The candidates a rule saw, and those of them it may take.
  type Finding = readonly [seen: RuleItem[], usable: RuleItem[]];
  const uncontradicted = (item: RuleItem, seen: RuleItem[]): Finding => {
    const clean = seen.filter(
      (row) => !conflicts(item.providerIds, row.providerIds),
    );
    // One contradicted beside others: which the gone item is cannot be told.
    return [seen, seen.length > 1 && clean.length < seen.length ? [] : clean];
  };
  const find = (item: RuleItem): Finding => {
    const shared = [
      ...new Set(
        identity(item.providerIds).flatMap(
          ([key, value]) => byId.get(pairKey(item.item.kind, key, value)) ?? [],
        ),
      ),
    ].filter(
      (row) =>
        row.item.id !== item.item.id &&
        sharesIdentity(item.providerIds, row.providerIds),
    );
    if (shared.length > 0) return [shared, shared];

    const seriesId = item.item.seriesId;
    const goneSeries =
      seriesId === null || after.series.has(seriesId)
        ? undefined
        : before.series.get(seriesId);
    const back = goneSeries === undefined ? undefined : moved(goneSeries);
    const keys = [
      episodeKey(item),
      back === undefined ? null : episodeKey(item, back),
    ];
    const episodes = keys.flatMap((key) =>
      key === null ? [] : (byEpisode.get(key) ?? []),
    );
    const film = filmKey(item);
    const found = (
      item.item.kind === "Episode"
        ? episodes
        : film === null
          ? []
          : (byFilm.get(film) ?? [])
    ).filter((row) => row.item.id !== item.item.id);
    return uncontradicted(item, [...new Set(found)]);
  };

  const chosen = new Map<CanonicalId, CanonicalId>();
  const claims = new Map<CanonicalId, number>();
  const voided = new Set<CanonicalId>();
  for (const item of before.items) {
    if (!gone.has(item.item.id)) continue;
    const [, usable] = find(item);
    if (usable.length > 1) {
      for (const row of usable) voided.add(row.item.id);
    } else if (usable.length === 1 && withinRuntime(item, usable[0]!)) {
      const to = usable[0]!.item.id;
      chosen.set(item.item.id, to);
      claims.set(to, (claims.get(to) ?? 0) + 1);
    }
  }
  for (const [from, to] of chosen) {
    if (claims.get(to) !== 1 || voided.has(to)) chosen.delete(from);
  }
  return chosen;
}
