// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
// Fire's `ReIdMatchTest`.
import type { RuleItem, RuleSeries, RuleSnapshot } from "../../../model/types";
import { idOf } from "../../../testing/snapshots";
import { reIdMatch } from "../reIdMatch";

type Ids = Record<string, string>;
const ids = (of: Ids) => new Map(Object.entries(of));

function row(
  n: number,
  kind: "Movie" | "Episode",
  o: {
    name?: string;
    year?: number | null;
    minutes?: number;
    ids?: Ids;
    series?: number | null;
    season?: number | null;
    number?: number | null;
  },
): RuleItem {
  const episode = kind === "Episode";
  return {
    item: {
      id: idOf(n),
      kind,
      runtimeMs: BigInt(o.minutes ?? (episode ? 30 : 90)) * 60_000n,
      productionYear: o.year === undefined ? (episode ? null : 1999) : o.year,
      seriesId: o.series == null ? null : idOf(o.series),
      seasonNumber: episode ? (o.season === undefined ? 1 : o.season) : null,
      episodeNumber: episode ? (o.number === undefined ? 2 : o.number) : null,
    },
    name: o.name ?? "invented",
    providerIds: ids(o.ids ?? {}),
  } as unknown as RuleItem;
}
const film = (n: number, o: Parameters<typeof row>[2] = {}) =>
  row(n, "Movie", o);
const episode = (
  n: number,
  series: number | null,
  o: Parameters<typeof row>[2] = {},
) => row(n, "Episode", { series, ...o });
const show = (n: number, name = "invented show", of: Ids = {}) =>
  ({ id: idOf(n), name, providerIds: ids(of) }) as unknown as RuleSeries;

function match(
  gone: RuleItem[],
  live: RuleItem[],
  liveSeries: RuleSeries[] = [],
  goneSeries: RuleSeries[] = [],
) {
  const snapshot = (items: RuleItem[], series: RuleSeries[]) =>
    ({
      items,
      series: new Map(series.map((s) => [s.id, s])),
    }) as unknown as RuleSnapshot;
  return [
    ...reIdMatch(
      snapshot(gone, goneSeries),
      snapshot(live, liveSeries),
      new Set(gone.map((g) => g.item.id)),
    ),
  ];
}
const to = (...pairs: [number, number][]) =>
  pairs.map(([a, b]) => [idOf(a), idOf(b)]);

describe("reIdMatch", () => {
  it("matches a shared identity id, but not one two candidates share, another kind's, or a collection's", () => {
    const gone = film(1, { name: "old", year: null, ids: { tmdb: "5" } });
    const live = film(2, { name: "new", year: null, ids: { tmdb: "5" } });
    expect(match([gone], [live])).toEqual(to([1, 2]));
    expect(match([gone], [live, film(3, { ids: { tmdb: "5" } })])).toEqual([]);
    expect(match([gone], [episode(4, 9, { ids: { tmdb: "5" } })])).toEqual([]);
    expect(
      match(
        [film(1, { name: "a", ids: { tmdbcollection: "7" } })],
        [film(2, { name: "b", ids: { tmdbcollection: "7" } })],
      ),
    ).toEqual([]);
  });

  it("takes an identity id that differs as no match, by any rule", () => {
    const both = { imdb: "tt1", tmdb: "5" };
    expect(
      match(
        [film(1, { ids: both })],
        [film(2, { ids: { imdb: "tt1", tmdb: "6" } })],
      ),
    ).toEqual([]);
    expect(
      match(
        [film(1, { ids: { tmdb: "5" } })],
        [film(2, { ids: { tmdb: "6" } }), film(3)],
      ),
    ).toEqual([]);
    expect(
      match(
        [episode(1, 100, { ids: { tvdb: "1" } })],
        [episode(2, 100, { ids: { tvdb: "2" } })],
      ),
    ).toEqual([]);
  });

  it("matches a film by name and year, both known", () => {
    expect(match([film(1)], [film(2), film(3, { year: 2001 })])).toEqual(
      to([1, 2]),
    );
    expect(match([film(1, { year: null })], [film(2, { year: null })])).toEqual(
      [],
    );
    expect(match([film(1, { name: "  " })], [film(2, { name: "  " })])).toEqual(
      [],
    );
  });

  it("matches an episode of the same series, season and number", () => {
    expect(
      match(
        [episode(1, 100)],
        [episode(2, 100), episode(3, 100, { number: 3 }), episode(4, 101)],
      ),
    ).toEqual(to([1, 2]));
    expect(
      match(
        [episode(1, 100, { number: null })],
        [episode(2, 100, { number: null })],
      ),
    ).toEqual([]);
  });

  it("follows a series that moved: by identity id, else by its one name", () => {
    const live = [episode(2, 200), episode(3, 201)];
    expect(
      match(
        [episode(1, 100)],
        live,
        [show(200, "new", { tvdb: "7" }), show(201, "other")],
        [show(100, "old", { tvdb: "7" })],
      ),
    ).toEqual(to([1, 2]));
    expect(
      match([episode(1, 100)], live, [show(200), show(201, "x")], [show(100)]),
    ).toEqual(to([1, 2]));
    expect(
      match([episode(1, 100)], live, [show(200), show(201)], [show(100)]),
    ).toEqual([]);
    expect(
      match([episode(1, 100)], live, [show(200, "")], [show(100, "")]),
    ).toEqual([]);
    expect(match([episode(1, 100)], live, [show(200)])).toEqual([]);
  });

  it("allows a runtime within two minutes or two percent, and falls through to no looser rule", () => {
    const pair = (a: number, b: number) =>
      match([film(1, { minutes: a })], [film(2, { minutes: b })]).length;
    expect([
      pair(90, 92),
      pair(90, 93),
      pair(200, 204),
      pair(200, 205),
    ]).toEqual([1, 0, 1, 0]);
    expect(
      match(
        [film(1, { ids: { tmdb: "5" } })],
        [film(2, { ids: { tmdb: "5" }, minutes: 120 }), film(3)],
      ),
    ).toEqual([]);
  });

  it("is one to one: a candidate two gone items choose or one saw among several is nobody's", () => {
    expect(match([film(1), film(2)], [film(3)])).toEqual([]);
    const ambiguous = film(1, { name: "twin" });
    const unique = film(2, { name: "other", year: 1980, ids: { tmdb: "5" } });
    const live = [
      film(3, { name: "twin" }),
      film(4, { name: "twin", ids: { tmdb: "5" } }),
    ];
    expect(match([ambiguous, unique], live)).toEqual([]);
    expect(
      match(
        [film(1, { name: "a" }), film(2, { name: "b" })],
        [film(3, { name: "a" }), film(4, { name: "b" })],
      ),
    ).toEqual(to([1, 3], [2, 4]));
  });
});
