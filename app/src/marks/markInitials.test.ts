import {
  assignInitials,
  markBandOf,
  MARK_BANDS,
  type MarkChannel,
} from "./markInitials";

// Ported from the reference's feature/guide MarkInitialsTest.kt, same names and expected values. The Kotlin `shuffled`
// with a seeded java.util.Random has no counterpart here; the roster is shuffled by a fixed reversal and rotation
// instead, which tests the same thing (the result does not depend on arrival order).

const ch = (number: number, name: string): MarkChannel => ({
  id: `c${number}`,
  number,
  name,
});
const initialsOf = (...channels: MarkChannel[]): Map<string, string> =>
  assignInitials(channels);
const at = (m: Map<string, string>, number: number): string | undefined =>
  m.get(`c${number}`);
const count = (s: string): number => Array.from(s).length;

describe("assignInitials", () => {
  it("gives the spec samples their initials", () => {
    const roster: [MarkChannel, string][] = [
      [ch(8, "Sing-Along Station"), "SS"],
      [ch(16, "Saturday Morning"), "SM"],
      [ch(56, "Snowglobe"), "Sn"],
      [ch(102, "Laugh Track"), "LT"],
      [ch(110, "Vertical Hold"), "VH"],
      [ch(178, "Backstage Pass"), "BP"],
      [ch(204, "Prestige"), "Pr"],
      [ch(212, "Order in the Court"), "OC"],
      [ch(316, "The Midnight Projector"), "MP"],
      [ch(404, "Tokyo After School"), "TS"],
      [ch(416, "Tea Time"), "TT"],
      [ch(504, "After Hours"), "AH"],
    ];
    // Computed in one call over a roster that also holds the clashing Spooky Sleepover and Hey, Science!.
    const all = [
      ...roster.map((r) => r[0]),
      ch(76, "Spooky Sleepover"),
      ch(32, "Hey, Science!"),
    ];
    const shuffled = [...all.slice(5).reverse(), ...all.slice(0, 5)];
    const result = assignInitials(shuffled);
    for (const [channel, expected] of roster) {
      expect(result.get(channel.id)).toBe(expected);
    }
    expect(at(result, 76)).toBe("Sp");
    expect(at(result, 32)).toBe("HS");
  });

  it("sends the higher number to its first word on a collision in a band", () => {
    const a = initialsOf(
      ch(76, "Spooky Sleepover"),
      ch(8, "Sing-Along Station"),
    );
    expect(at(a, 8)).toBe("SS");
    expect(at(a, 76)).toBe("Sp");
    // Whichever is lower keeps the two-word form, whatever order they arrive in.
    const b = initialsOf(
      ch(8, "Spooky Sleepover"),
      ch(76, "Sing-Along Station"),
    );
    expect(at(b, 8)).toBe("SS");
    expect(at(b, 76)).toBe("Si");
    // A third clash that the fallback cannot fix is kept, and never grows past two characters.
    const c = initialsOf(
      ch(4, "Sing Song"),
      ch(8, "Sing-Along Station"),
      ch(12, "Sing Sleep"),
      ch(16, "Sad Song"),
    );
    expect(at(c, 4)).toBe("SS");
    expect(at(c, 8)).toBe("Si");
    expect(at(c, 12)).toBe("Si");
    expect(at(c, 16)).toBe("Sa");
  });

  it("does not count a collision across bands", () => {
    const r = initialsOf(
      ch(8, "Sing-Along Station"),
      ch(108, "Sunday Showcase"),
      ch(299, "Slow Stories"),
    );
    expect(at(r, 8)).toBe("SS");
    expect(at(r, 108)).toBe("SS");
    expect(at(r, 299)).toBe("SS");
  });

  it("gives empty names a safe fallback", () => {
    const r = initialsOf(
      ch(1, ""),
      ch(2, "   "),
      ch(3, "The"),
      ch(4, "&"),
      ch(5, "A and The of in an"),
      ch(6, "!!!"),
    );
    for (let n = 1; n <= 6; n++) expect(at(r, n)).toBe("?");
  });

  it("gives non-Latin and emoji names one or two characters", () => {
    const party = "\u{1F389}"; // a surrogate pair
    const r = initialsOf(
      ch(1, `${party} Party Night`),
      ch(2, party),
      ch(3, "Привет Мир"),
      ch(4, "東京 夜"),
      ch(5, "Привет"),
      ch(6, `${party}Fun`),
    );
    expect(at(r, 1)).toBe(`${party}N`);
    expect(at(r, 2)).toBe(party);
    expect(at(r, 3)).toBe("ПМ");
    expect(at(r, 4)).toBe("東夜");
    expect(at(r, 5)).toBe("Пр");
    for (let n = 1; n <= 6; n++) {
      const s = at(r, n) as string;
      expect(count(s)).toBeGreaterThanOrEqual(1);
      expect(count(s)).toBeLessThanOrEqual(2);
      // Never half a surrogate pair.
      expect(s).not.toMatch(
        /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/,
      );
    }
  });

  it("never throws and never returns more than two characters", () => {
    const party = "\u{1F389}";
    const names = [
      "",
      " ",
      "     ",
      "!",
      "?!?!",
      "---",
      "...",
      "The",
      "A",
      "A & B",
      "&",
      "a",
      "ab",
      "1",
      "24",
      "24 Hours",
      "x".repeat(200),
      "word ".repeat(40),
      `${party}${party}${party}`,
      "Latin Кириллица 日本語",
      "العربية قناة",
      "\u0000\u0001",
      "ß",
      "ǆ ǅ",
      "İstanbul",
      "O'Neil's Place",
      "Kids' Odds & Ends",
      "-a-b-c-",
      "\uD83C",
      "\uDF89 x",
      "á b́",
      "ΑΒΓ Δ",
    ];
    expect(names).toHaveLength(32);
    const channels = names.map((n, i) => ch(100 + i, n));
    const r = assignInitials(channels);
    expect(r.size).toBe(names.length);
    for (const c of channels) {
      const s = r.get(c.id) as string;
      expect(s.length).toBeGreaterThan(0);
      expect(count(s)).toBeLessThanOrEqual(2);
    }
    // And the same names all in one band as duplicates, so every fallback path runs.
    const dup = [
      ...names.map((n, i) => ch(100 + i, n)),
      ...names.map((n, i) => ch(150 + i, n)),
    ];
    for (const v of assignInitials(dup).values()) {
      expect(count(v)).toBeGreaterThanOrEqual(1);
      expect(count(v)).toBeLessThanOrEqual(2);
    }
  });

  it("handles punctuation, hyphens and stop words", () => {
    const r = initialsOf(
      ch(1, "Hey, Science!"),
      ch(2, "Sing-Along Station"),
      ch(3, "Kids' Odds & Ends"),
      ch(4, "tea time"),
    );
    expect(at(r, 1)).toBe("HS");
    expect(at(r, 2)).toBe("SS");
    expect(at(r, 3)).toBe("KE");
    expect(at(r, 4)).toBe("TT");
  });
});

describe("markBandOf", () => {
  it("covers the bands and the edges", () => {
    expect(markBandOf(0)).toBe("kids");
    expect(markBandOf(-5)).toBe("kids");
    expect(markBandOf(1)).toBe("kids");
    expect(markBandOf(99)).toBe("kids");
    expect(markBandOf(100)).toBe("general");
    expect(markBandOf(199)).toBe("general");
    expect(markBandOf(200)).toBe("drama");
    expect(markBandOf(399)).toBe("genre");
    expect(markBandOf(400)).toBe("world");
    expect(markBandOf(500)).toBe("premium");
    expect(markBandOf(599)).toBe("premium");
    expect(markBandOf(600)).toBe("beyond");
    expect(markBandOf(1000)).toBe("beyond");
    expect(MARK_BANDS).toHaveLength(7);
  });
});
