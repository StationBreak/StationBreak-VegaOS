import {
  decodeCollectionMembersPage,
  decodeCollectionsPage,
  decodeSeries,
  decodeSeriesPage,
} from "../seriesWire";

const ID_1 = "11111111111111111111111111111111";
const ID_2 = "22222222222222222222222222222222";
const NOT_JELLYFIN = {
  kind: "failure",
  error: { kind: "NotJellyfin", causes: [] },
};

function page(items: unknown[], extra: Record<string, unknown> = {}): string {
  return JSON.stringify({
    Items: items,
    TotalRecordCount: items.length,
    ...extra,
  });
}

describe("decodeSeriesPage", () => {
  test("decodes fields, keeps the rating exactly, empties the lists, and takes StartIndex", () => {
    const r = decodeSeriesPage(
      page(
        [
          {
            Id: ID_1,
            Name: "A",
            OfficialRating: "",
            Genres: ["G"],
            Tags: null,
          },
          { Id: ID_2, OfficialRating: " ", Studios: [null, { Name: "S" }, {}] },
          { Id: "{33333333-3333-3333-3333-333333333333}" },
        ],
        { StartIndex: 7 },
      ),
    );
    if (r.kind !== "ok") throw new Error("expected ok");
    expect(r.value.startIndex).toBe(7);
    expect(r.value.totalCount).toBe(3);
    const [a, b, c] = r.value.series;
    expect(a.officialRating).toBe("");
    expect(a.genres).toEqual(["G"]);
    expect(a.tags).toEqual([]);
    expect(b.name).toBe("");
    expect(b.officialRating).toBe(" ");
    expect(b.studios).toEqual(["S"]);
    expect(c.id).toBe("33333333333333333333333333333333");
    expect(c.officialRating).toBeNull();
  });

  test.each([
    ["not JSON", "{"],
    ["a root that is not an object", "[]"],
    ["no Items", "{}"],
    ["Items that is not an array", '{"Items":{}}'],
    ["a negative total", page([], { TotalRecordCount: -1 })],
    ["a fractional start", page([], { StartIndex: 1.5 })],
    ["a total past Int32", page([], { TotalRecordCount: 2 ** 31 })],
    ["a string total", page([], { TotalRecordCount: "1" })],
    ["an entry that is not an object", page([5])],
    ["an entry with no Id", page([{ Name: "x" }])],
    ["an Id that is not an id", page([{ Id: "nope" }])],
    ["a numeric Id", page([{ Id: 5 }])],
    ["a numeric Name", page([{ Id: ID_1, Name: 5 }])],
    ["a numeric rating", page([{ Id: ID_1, OfficialRating: 5 }])],
    ["Genres that is not an array", page([{ Id: ID_1, Genres: "x" }])],
    ["a non-string genre", page([{ Id: ID_1, Genres: [1] }])],
    ["a non-string tag", page([{ Id: ID_1, Tags: ["a", null] }])],
    ["Studios that is not an array", page([{ Id: ID_1, Studios: {} }])],
    ["a studio that is not an object", page([{ Id: ID_1, Studios: ["S"] }])],
    [
      "a studio with a numeric name",
      page([{ Id: ID_1, Studios: [{ Name: 1 }] }]),
    ],
  ])("%s fails the whole page as NotJellyfin", (_name, text) => {
    expect(decodeSeriesPage(text)).toEqual(NOT_JELLYFIN);
  });

  test("one bad entry fails the page even after good ones", () => {
    expect(
      decodeSeriesPage(page([{ Id: ID_1 }, { Id: ID_2, Genres: 3 }])),
    ).toEqual(NOT_JELLYFIN);
  });

  test("ProviderIds that is not an object is an empty map, and a __proto__ key is an ordinary key", () => {
    const r = decodeSeriesPage(
      '{"Items":[{"Id":"' +
        ID_1 +
        '","ProviderIds":5},{"Id":"' +
        ID_2 +
        '","ProviderIds":{"__proto__":"x","imdb":"tt1"}}],"TotalRecordCount":2}',
    );
    if (r.kind !== "ok") throw new Error("expected ok");
    expect(r.value.series[0].providerIds.size).toBe(0);
    expect(r.value.series[1].providerIds.get("imdb")).toBe("tt1");
  });

  test("no server text reaches the error", () => {
    const r = decodeSeriesPage(
      page([{ Id: ID_1, Name: 5, Tags: ["leaky-text"] }]),
    );
    expect(JSON.stringify(r)).not.toContain("leaky");
  });
});

describe("decodeSeries", () => {
  test("a series decodes; another type or no type is null", () => {
    const s = decodeSeries(
      JSON.stringify({ Id: ID_1, Name: "S", Type: "Series" }),
    );
    if (s.kind !== "ok" || s.value === null) throw new Error("expected series");
    expect(s.value.name).toBe("S");
    expect(decodeSeries(JSON.stringify({ Id: ID_1, Type: "Movie" }))).toEqual({
      kind: "ok",
      value: null,
    });
    expect(decodeSeries(JSON.stringify({ Id: ID_1 }))).toEqual({
      kind: "ok",
      value: null,
    });
  });

  test("a non-series is null even when its other fields are wrong-typed (type is checked first)", () => {
    expect(
      decodeSeries(JSON.stringify({ Id: 1, Type: "Movie", Name: 2 })),
    ).toEqual({
      kind: "ok",
      value: null,
    });
  });

  test.each([
    ["not JSON", "x"],
    ["an array", "[]"],
    ["a numeric Type", JSON.stringify({ Type: 1 })],
    ["a series with a bad Id", JSON.stringify({ Id: "no", Type: "Series" })],
    [
      "a series with a bad field",
      JSON.stringify({ Id: ID_1, Type: "Series", Tags: 1 }),
    ],
  ])("%s fails as NotJellyfin", (_n, text) => {
    expect(decodeSeries(text)).toEqual(NOT_JELLYFIN);
  });
});

describe("decodeCollectionsPage", () => {
  test("decodes ids and names, ignoring other fields", () => {
    const r = decodeCollectionsPage(
      page([{ Id: ID_1, Name: "Box", Genres: 5 }, { Id: ID_2 }]),
    );
    if (r.kind !== "ok") throw new Error("expected ok");
    expect(r.value.collections).toEqual([
      { id: ID_1, name: "Box" },
      { id: ID_2, name: "" },
    ]);
  });

  test.each([
    ["a bad Id", page([{ Id: "x" }])],
    ["a numeric Name", page([{ Id: ID_1, Name: 1 }])],
    ["a non-object entry", page(["x"])],
    ["no Items", "{}"],
  ])("%s fails as NotJellyfin", (_n, text) => {
    expect(decodeCollectionsPage(text)).toEqual(NOT_JELLYFIN);
  });
});

describe("decodeCollectionMembersPage", () => {
  test("maps every kind, and an unknown, absent or inherited-looking type is Other", () => {
    const types = [
      "Movie",
      "Episode",
      "Series",
      "Season",
      "BoxSet",
      "Audio",
      "__proto__",
      "constructor",
      "movie",
    ];
    const r = decodeCollectionMembersPage(
      page([
        ...types.map((Type, i) => ({
          Id: `${String(i + 1).repeat(32)}`,
          Type,
        })),
        { Id: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" },
      ]),
    );
    if (r.kind !== "ok") throw new Error("expected ok");
    expect(r.value.members.map((m) => m.kind)).toEqual([
      "Movie",
      "Episode",
      "Series",
      "Season",
      "Collection",
      "Other",
      "Other",
      "Other",
      "Other",
      "Other",
    ]);
  });

  test.each([
    ["a bad Id", page([{ Id: "x", Type: "Movie" }])],
    ["a numeric Type", page([{ Id: ID_1, Type: 1 }])],
    ["a non-object entry", page([null])],
  ])("%s fails as NotJellyfin", (_n, text) => {
    expect(decodeCollectionMembersPage(text)).toEqual(NOT_JELLYFIN);
  });
});
