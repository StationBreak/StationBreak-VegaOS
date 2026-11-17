// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import {
  GENRE_MAX,
  GENRES_MAX,
  MARKS_MAX,
  OVERVIEW_MAX,
  bound,
  genres,
  overview,
  TRACK_TITLE_MAX,
  trackTitle,
} from "../serverText";

/** Hostile characters are built from code points, not written as escapes a formatter could turn into the raw text. */
const ch = (code: number): string => String.fromCodePoint(code);

describe("bounds", () => {
  test("hostile input is cut before the regexes run", () => {
    const hostile = "x".repeat(1_000_000);
    const bounded = bound(hostile, OVERVIEW_MAX);
    expect(bounded.length).toBeLessThan(hostile.length / 50);
    expect(overview(hostile)?.length).toBe(OVERVIEW_MAX);
    expect(bound(hostile, GENRE_MAX).length).toBeLessThanOrEqual(GENRE_MAX * 8);
  });

  test("hostile angle brackets, entities and tags do not blow up", () => {
    for (const piece of ["<", "<br", "&#", "<li ", "&", "</", "<p><", "&#x"]) {
      const hostile = piece.repeat(1_000_000);
      const started = Date.now();
      overview(hostile);
      genres([hostile]);
      expect(Date.now() - started).toBeLessThan(5_000);
    }
  });

  test("the cap never splits a surrogate pair", () => {
    const text = "x".repeat(OVERVIEW_MAX - 1) + ch(0x1f600);
    expect(overview(text)).toBe("x".repeat(OVERVIEW_MAX - 1));
  });

  test("the pre-cut can leave half of a pair at the end, and it is dropped", () => {
    const cut = "x".repeat(OVERVIEW_MAX * 8 - 1) + ch(0x1f600);
    const result = overview(cut);
    expect(result).not.toBeNull();
    expect(/[\ud800-\udfff]/.test(result ?? "")).toBe(false);
  });
});

describe("markup", () => {
  test("paragraphs, divisions and list items keep a line break", () => {
    expect(overview("<p>One</p><p>Two</p>")).toBe("One\nTwo");
    expect(overview("<DIV>One</DIV><div>Two</Div >")).toBe("One\nTwo");
    expect(overview('<ul><li>A</li><LI class="x">B</li></ul>')).toBe("A\n\nB");
  });

  test("a genre with a break gets a space, not glued words", () => {
    expect(genres(["Sci</p>Fi"])).toEqual(["Sci Fi"]);
    expect(genres(["Sci<br>Fi"])).toEqual(["Sci Fi"]);
  });

  test("other tags, comments and scripts' tags are dropped, their text stays as text", () => {
    expect(overview("a<b>b</b><script>x</script>c")).toBe("abxc");
    expect(overview("a<!-- c -->b")).toBe("ab");
  });

  test("blank line runs collapse", () => {
    expect(overview("a\n\n\n\n\nb")).toBe("a\n\nb");
    expect(overview("a<br><br><br>b")).toBe("a\n\nb");
    expect(overview("a\nb")).toBe("a\nb");
  });

  test("entities cannot smuggle characters past the strip", () => {
    expect(overview("a&#x202E;b")).toBe("ab");
    expect(overview("a&#0;b")).toBe("ab");
    expect(overview("a&#x2028;b")).toBe("a\nb");
    expect(overview("a&#xD800;b")).toBe("ab");
    expect(overview("a&#1114112;b")).toBe("ab");
    expect(overview("a&amp;lt;b")).toBe("a&lt;b");
  });

  test("an entity cannot smuggle a tag in: decoding comes after the tags are removed", () => {
    expect(overview("a&lt;script&gt;b")).toBe("a<script>b");
    expect(overview("a&#60;b&#62;c")).toBe("a<b>c");
  });

  test("named entities: the table, any case, unknown ones as sent, and __proto__ is just unknown", () => {
    expect(overview("&amp;&lt;&gt;&quot;&apos;&AMP;")).toBe("&<>\"'&");
    expect(overview("a&nbsp;b")).toBe("a b");
    expect(overview("&bogus; &__proto__; &constructor;")).toBe(
      "&bogus; &__proto__; &constructor;",
    );
  });
});

describe("characters", () => {
  test("supplementary tag characters are stripped", () => {
    const tags = [0xe0001, 0xe0020, 0xe0041, 0xe007f].map(ch).join("");
    expect(overview(`a${tags}b`)).toBe("ab");
  });

  test("unpaired surrogates are dropped, a real pair is kept", () => {
    const high = String.fromCharCode(0xd83d);
    const low = String.fromCharCode(0xde00);
    expect(overview(`a${high}b`)).toBe("ab");
    expect(overview(`a${low}b`)).toBe("ab");
    expect(overview(`a${high}${low}b`)).toBe(`a${ch(0x1f600)}b`);
  });

  test("direction controls and format characters are stripped", () => {
    const formats = [
      0x202a, 0x202e, 0x2066, 0x2069, 0x200e, 0x200f, 0x061c, 0x206a, 0x206f,
      0xfeff, 0x200b, 0x00ad,
    ];
    for (const code of formats) {
      expect(overview(`a${ch(code)}b`)).toBe("ab");
    }
  });

  test("C0 and C1 controls are stripped", () => {
    for (const code of [0x00, 0x01, 0x07, 0x1b, 0x1f, 0x7f, 0x80, 0x85, 0x9f]) {
      expect(overview(`a${ch(code)}b`)).toBe("ab");
    }
  });

  test("the joiner and the non-joiner stay", () => {
    expect(overview(`a${ch(0x200d)}b${ch(0x200c)}c`)).toBe(
      `a${ch(0x200d)}b${ch(0x200c)}c`,
    );
  });

  test("line and paragraph separators are new lines in an overview and go from a genre", () => {
    expect(overview(`a${ch(0x2028)}b${ch(0x2029)}c`)).toBe("a\nb\nc");
    expect(genres([`a${ch(0x2028)}b`])).toEqual(["ab"]);
  });

  test("tab and a lone carriage return become a space; CRLF is one new line", () => {
    expect(overview("a\tb\rc")).toBe("a b c");
    expect(overview("a\r\nb")).toBe("a\nb");
  });

  test("ordinary text, accents and emoji come through", () => {
    expect(overview("Café 中文 " + ch(0x1f600))).toBe(
      "Café 中文 " + ch(0x1f600),
    );
  });
});

describe("combining marks", () => {
  test("a run of marks is capped", () => {
    const marks = ch(0x0301).repeat(50);
    expect(overview(`a${marks}b`)).toBe(
      "a" + ch(0x0301).repeat(MARKS_MAX) + "b",
    );
  });

  test("a run of marks above U+FFFF is capped", () => {
    const marks = ch(0x1d167).repeat(50);
    expect(overview(`a${marks}b`)).toBe(
      "a" + ch(0x1d167).repeat(MARKS_MAX) + "b",
    );
  });

  test("invisible characters between marks do not restart the count", () => {
    const interleaved = (ch(0x0301) + ch(0x200b)).repeat(50);
    expect(overview(`a${interleaved}b`)).toBe(
      "a" + ch(0x0301).repeat(MARKS_MAX) + "b",
    );
    const withControls = (ch(0x0301) + ch(0x0007) + ch(0x202e)).repeat(50);
    expect(overview(`a${withControls}b`)).toBe(
      "a" + ch(0x0301).repeat(MARKS_MAX) + "b",
    );
  });

  test("a visible character or a space restarts the count", () => {
    const text = `a${ch(0x0301).repeat(4)}b${ch(0x0301).repeat(4)} ${ch(0x0301).repeat(4)}c`;
    expect(overview(text)).toBe(text);
  });

  test("a kept new line restarts the count in an overview, but a dropped one does not in a genre", () => {
    const four = ch(0x0301).repeat(4);
    const text = `a${four}\n${four}b`;
    expect(overview(text)).toBe(text);
    expect(genres([`a${four}${ch(0x2028)}${four}b`])).toEqual([`a${four}b`]);
  });

  test("a genre's marks are capped the same way", () => {
    expect(genres([`a${(ch(0x0301) + ch(0x200b)).repeat(50)}b`])).toEqual([
      "a" + ch(0x0301).repeat(MARKS_MAX) + "b",
    ]);
  });
});

describe("what the runtime cannot vouch for", () => {
  test("unassigned, private-use and noncharacter code points are dropped (fail closed)", () => {
    for (const code of [
      0x0378, 0xe000, 0xf8ff, 0xfdd0, 0xffff, 0x10ffff, 0xe0fff,
    ]) {
      expect(overview(`a${ch(code)}b`)).toBe("ab");
    }
  });

  test("the hieroglyph format controls added in Unicode 15 are dropped", () => {
    expect(overview(`a${ch(0x13430)}${ch(0x1343f)}b`)).toBe("ab");
  });

  test("a run of enclosing marks is capped like a run of non-spacing marks", () => {
    expect(overview(`a${ch(0x0489).repeat(1500)}b`)).toBe(
      `a${ch(0x0489).repeat(MARKS_MAX)}b`,
    );
    const mixed = (ch(0x0301) + ch(0x0489)).repeat(20);
    expect(overview(`a${mixed}b`)).toBe(
      `a${(ch(0x0301) + ch(0x0489)).repeat(2)}b`,
    );
  });

  test("a tag with a no-break space is a plain tag, not a line break, as in Java", () => {
    expect(overview(`a<br${ch(0xa0)}>b`)).toBe("ab");
    expect(overview("a<br >b")).toBe("a\nb");
    expect(overview(`a</p${ch(0xa0)}>b`)).toBe("ab");
  });
});

describe("trimming", () => {
  test("the ends lose every Unicode whitespace, no-break spaces included (kotlinText.ts)", () => {
    const spaces = [
      0x20, 0x09, 0x0a, 0x0b, 0x0c, 0x0d, 0x1c, 0x1f, 0x85, 0x1680, 0x2000,
      0x2006, 0x2008, 0x200a, 0x2028, 0x2029, 0x205f, 0x3000,
    ];
    for (const code of spaces) {
      // U+0085 is a C1 control and goes anyway; every other one must be trimmed by the whitespace rule.
      expect(overview(`${ch(code)}a${ch(code)}`)).toBe("a");
    }
  });

  test("interior whitespace is kept", () => {
    expect(overview(`a${ch(0xa0)}b  c`)).toBe(`a${ch(0xa0)}b  c`);
  });

  test("the cap is applied before the end trim", () => {
    const text = "x".repeat(OVERVIEW_MAX - 1) + " yyyy";
    expect(overview(text)).toBe("x".repeat(OVERVIEW_MAX - 1));
  });

  test("nothing left is null", () => {
    expect(overview("<p></p> " + ch(0x202e))).toBeNull();
    expect(overview("")).toBeNull();
    expect(overview(null)).toBeNull();
    expect(overview(`${ch(0x2003)}${ch(0x3000)}`)).toBeNull();
    for (const code of [0xa0, 0x2007, 0x202f]) {
      expect(overview(ch(code).repeat(5))).toBeNull();
      expect(genres([ch(code), "A", ch(code).repeat(3)])).toEqual(["A"]);
    }
  });
});

describe("genres", () => {
  test("are taken in order, blanks dropped, at most GENRES_MAX", () => {
    expect(genres(["", "  ", "A", "B", "C", "D", "E", "F"])).toEqual([
      "A",
      "B",
      "C",
      "D",
      "E",
    ]);
    expect(GENRES_MAX).toBe(5);
  });

  test("each is single-line and at most GENRE_MAX characters", () => {
    expect(genres(["a\nb\n\nc"])).toEqual(
      ["a b c".replace(/ /g, "")].map(() => "abc"),
    );
    expect(genres(["y".repeat(100)])).toEqual(["y".repeat(GENRE_MAX)]);
  });

  test("a null or empty list is empty", () => {
    expect(genres(null)).toEqual([]);
    expect(genres([])).toEqual([]);
  });

  test("a genre of hostile length is bounded", () => {
    const out = genres(["<".repeat(500_000)]);
    expect(out.length).toBeLessThanOrEqual(1);
  });
});

describe("track titles", () => {
  test("a genre still drops a line break, unlike a title", () => {
    expect(genres(["a&#10;b"])).toEqual(["ab"]);
  });

  test("a title is one line, capped, and keeps no direction or control characters", () => {
    expect(trackTitle(`English${ch(0x202e)} yrotnemmoC${ch(0x07)}`)).toBe(
      "English yrotnemmoC",
    );
    expect(trackTitle("SDH\nfor the deaf")).toBe("SDH for the deaf");
    expect(trackTitle(`SDH${ch(0x2028)}for the deaf`)).toBe("SDH for the deaf");
    // A break written as an entity is a space too, so it cannot glue words and hide a flag.
    expect(trackTitle("SDH&#10;for")).toBe("SDH for");
    expect(trackTitle("Hearing&#x2028;Impaired")).toBe("Hearing Impaired");
    // Every other kind of break, raw or from an entity, and breaks in a row are one space.
    for (const gap of [
      "\r",
      "\r\n",
      "&#13;&#10;",
      ch(0x2029),
      "&#x2029;",
      "<br>",
      ch(0x0b),
      "&#11;",
      ch(0x0c),
      "&#12;",
      ch(0x85),
      "&#133;",
      ch(0x1e),
      "\n\n",
    ]) {
      expect(trackTitle(`Hearing${gap}Impaired`)).toBe("Hearing Impaired");
    }
    expect(trackTitle("x".repeat(1_000_000))?.length).toBe(TRACK_TITLE_MAX);
    expect(trackTitle(null)).toBeNull();
    expect(trackTitle(ch(0x200f) + ch(0x2066))).toBeNull();
  });
});
