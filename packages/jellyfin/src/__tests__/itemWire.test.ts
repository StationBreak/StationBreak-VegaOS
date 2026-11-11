import {
  createdAtOf,
  decodeItemsPage,
  premiereDateOf,
  providerIdsOf,
  runtimeOf,
  studiosOf,
} from "../itemWire";

const ID_A = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const ID_B = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";

function page(items: unknown[], extra: Record<string, unknown> = {}): string {
  return JSON.stringify({ Items: items, TotalRecordCount: 7, ...extra });
}

function decoded(text: string) {
  const result = decodeItemsPage(text);
  if (result.kind !== "ok") throw new Error("expected ok");
  return result.value;
}

describe("decodeItemsPage", () => {
  test("maps a full item", () => {
    const value = decoded(
      page([
        {
          Id: ID_A,
          Name: "Synthetic",
          Type: "Episode",
          RunTimeTicks: 36_000_000_000,
          ParentId: ID_B,
          DateCreated: "2024-03-05T10:20:30.1234567Z",
          PremiereDate: "2023-12-31T23:30:00-02:00",
          ProductionYear: 2023,
          OfficialRating: " TV-PG ",
          Genres: ["Drama"],
          Tags: ["t"],
          Studios: [{ Name: "Studio‮ One" }, null, { Name: "" }, {}],
          ProviderIds: { Imdb: "tt0000001", Bad: "a b" },
          SeriesId: ID_B,
          SeasonId: "{BBBBBBBB-BBBB-BBBB-BBBB-BBBBBBBBBBBB}",
          ParentIndexNumber: 2,
          IndexNumber: 3,
          Unknown: { x: 1 },
        },
      ]),
    );
    expect(value.totalCount).toBe(7);
    const item = value.items[0];
    expect(item.id).toBe(ID_A);
    expect(item.kind).toBe("Episode");
    expect(item.runtime).toBe(BigInt(3_600_000));
    expect(item.dateCreated).toBe(
      BigInt(Date.UTC(2024, 2, 5, 10, 20, 30, 123)),
    );
    expect(item.premiereDate).toBe("2024-01-01");
    expect(item.officialRating).toBe(" TV-PG ");
    expect(item.studios).toEqual(["Studio One"]);
    expect([...item.providerIds]).toEqual([["imdb", "tt0000001"]]);
    expect(item.seasonId).toBe(ID_B);
    expect([item.seasonNumber, item.episodeNumber]).toEqual([2, 3]);
  });

  test("absent fields give nulls and empty lists; unknown types are Other", () => {
    const item = decoded(page([{ Id: ID_A, Type: "Trailer" }])).items[0];
    expect(item.kind).toBe("Other");
    expect(item.name).toBe("");
    expect(item.runtime).toBeNull();
    expect(item.genres).toEqual([]);
    expect(item.providerIds.size).toBe(0);
    expect(item.officialRating).toBeNull();
  });

  test("a wrong-typed field, a bad id or a bad shape fails the whole page with no text", () => {
    const bad: string[] = [
      page([{ Id: ID_A, ProductionYear: "2020" }]),
      page([{ Id: ID_A, ProductionYear: 2020.5 }]),
      page([{ Id: ID_A, Name: 5 }]),
      page([{ Id: ID_A, Genres: "Drama" }]),
      page([{ Id: ID_A, Genres: [1] }]),
      page([{ Id: ID_A, Studios: {} }]),
      page([{ Id: ID_A, Studios: [5] }]),
      page([{ Id: ID_A, RunTimeTicks: "9" }]),
      page([{ Id: "../../etc" }]),
      page([{ Id: 7 }]),
      page([{ Id: ID_A, ParentId: "secret-looking-text" }]),
      page([{ Id: ID_A, SeriesId: 3 }]),
      page([42]),
      page([ID_A, { Id: ID_B }]),
      page([], { TotalRecordCount: "7" }),
      page([], { StartIndex: 1.5 }),
      page([], { StartIndex: -1 }),
      page([], { TotalRecordCount: -5 }),
      page([], { TotalRecordCount: 1e15 }),
      page([{ Id: ID_A, ProductionYear: 3_000_000_000 }]),
      page([{ Id: ID_A, IndexNumber: -3_000_000_000 }]),
      JSON.stringify({ Items: {} }),
      JSON.stringify([]),
      "not json",
    ];
    const failures: string[] = [];
    for (const text of bad) {
      const result = decodeItemsPage(text);
      if (result.kind === "ok") failures.push(text);
      else if (
        JSON.stringify(result.error) !== '{"kind":"NotJellyfin","causes":[]}'
      )
        failures.push(`kept text: ${text}`);
    }
    expect(failures).toEqual([]);
  });

  test("a missing total is null and a missing start index is 0", () => {
    const value = decoded(JSON.stringify({ Items: [] }));
    expect([value.totalCount, value.startIndex]).toEqual([null, 0]);
  });

  test("a runtime too big to be exact is no runtime, and zero or negative is none", () => {
    expect(
      decoded(page([{ Id: ID_A, RunTimeTicks: 1e20 }])).items[0].runtime,
    ).toBeNull();
    expect(runtimeOf(0)).toBeNull();
    expect(runtimeOf(-5)).toBeNull();
    expect(runtimeOf(19_999)).toBe(BigInt(1));
  });
});

describe("providerIdsOf and studiosOf", () => {
  test("keeps at most eight, preferred first, sorted; __proto__ is an ordinary key", () => {
    const raw: Record<string, string> = {};
    for (const k of ["a", "b", "c", "d", "e", "f", "g", "h", "i"])
      raw[k] = "v" + k;
    raw["tvdb"] = "1";
    raw["imdb"] = "2";
    const ids = providerIdsOf(raw);
    expect(ids.size).toBe(8);
    expect(ids.has("imdb") && ids.has("tvdb")).toBe(true);
    expect([...ids.keys()]).toEqual([...ids.keys()].sort());
    const proto = providerIdsOf(JSON.parse('{"__proto__":"x1"}'));
    expect([...proto]).toEqual([["__proto__", "x1"]]);
  });

  test("keys that differ only in case keep the value of the one that sorts first", () => {
    expect([...providerIdsOf({ imdb: "second", Imdb: "first" })]).toEqual([
      ["imdb", "first"],
    ]);
  });

  test("with more than eight, the lower-cased name decides the set and the order, as in the Kotlin TreeMap", () => {
    const raw: Record<string, string> = {};
    for (const k of [
      "Zz",
      "aa",
      "Bb",
      "cc",
      "Dd",
      "ee",
      "Ff",
      "gg",
      "Hh",
      "ii",
    ])
      raw[k] = "v";
    const names = [...providerIdsOf(raw).keys()];
    expect(names).toEqual(["aa", "bb", "cc", "dd", "ee", "ff", "gg", "hh"]);
  });

  test("rejects values with spaces, ; or =, long values and non-text; non-objects give empty", () => {
    const ids = providerIdsOf({
      a: "x;y",
      b: "x=y",
      c: "x y",
      d: "x".repeat(65),
      e: 5,
      f: "ok",
      "bad key": "v",
    });
    expect([...ids]).toEqual([["f", "ok"]]);
    expect(providerIdsOf("text").size).toBe(0);
    expect(providerIdsOf(null).size).toBe(0);
    expect(providerIdsOf([1]).size).toBe(0);
  });

  test("studios: cleaned, at most 16, long names dropped", () => {
    const raw = Array.from({ length: 20 }, (_, i) => ({ Name: `S${i}` }));
    expect(studiosOf(raw).length).toBe(16);
    expect(studiosOf([{ Name: "x".repeat(257) }, { Name: "ok" }])).toEqual([
      "ok",
    ]);
    expect(studiosOf("nope")).toEqual([]);
  });
});

describe("dates", () => {
  test("DateCreated honours offsets, reads no offset as UTC, floors fractions, and handles before 1970", () => {
    expect(createdAtOf("1970-01-01T00:00:00Z")).toBe(BigInt(0));
    expect(createdAtOf("1970-01-01T00:00:00")).toBe(BigInt(0));
    expect(createdAtOf("1970-01-01T01:00:00+01:00")).toBe(BigInt(0));
    expect(createdAtOf("1970-01-01T00:00:00.9999999Z")).toBe(BigInt(999));
    expect(createdAtOf("1969-12-31T23:59:59.9999999Z")).toBe(BigInt(-1));
    expect(createdAtOf("2024-02-29T12:00:00Z")).toBe(
      BigInt(Date.UTC(2024, 1, 29, 12)),
    );
  });

  test("unreadable or impossible dates are null, never an error", () => {
    const bad = [
      "",
      "2024-02-30T00:00:00Z",
      "2023-02-29T00:00:00Z",
      "2024-13-01T00:00:00Z",
      "2024-01-01T24:00:00Z",
      "2024-01-01T00:60:00Z",
      "2024-01-01T00:00:00+19:00",
      "2024-01-01",
      "tomorrow",
      "2024-01-01T00:00:00.1234567890Z",
    ];
    expect(bad.filter((t) => createdAtOf(t) !== null)).toEqual([]);
    expect(createdAtOf(null)).toBeNull();
  });

  test("leap years follow the century rules", () => {
    expect(createdAtOf("2000-02-29T00:00:00Z")).toBe(
      BigInt(Date.UTC(2000, 1, 29)),
    );
    expect(createdAtOf("1900-02-29T00:00:00Z")).toBeNull();
    expect(createdAtOf("2100-02-29T00:00:00Z")).toBeNull();
  });

  test("PremiereDate is the UTC calendar date; the offset can move it; year 0 is refused", () => {
    expect(premiereDateOf("2024-01-01T00:30:00+02:00")).toBe("2023-12-31");
    expect(premiereDateOf("2023-12-31T23:30:00-02:00")).toBe("2024-01-01");
    expect(premiereDateOf("2024-06-15T00:00:00")).toBe("2024-06-15");
    expect(premiereDateOf("0001-01-01T00:00:00Z")).toBe("0001-01-01");
    expect(premiereDateOf("0000-06-01T00:00:00Z")).toBeNull();
    expect(premiereDateOf("0001-01-01T00:00:00+02:00")).toBeNull();
    expect(premiereDateOf(null)).toBeNull();
  });
});
