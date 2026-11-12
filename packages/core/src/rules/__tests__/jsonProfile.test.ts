// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { ExampleFiles } from "../../testing/exampleFiles";
import { PLACEHOLDER_ID, readOk } from "../../testing/rulesSupport";
import { readRulesBytes, readRulesText } from "../reader";
import { writeRules } from "../writer";
import { RULES_LIMITS } from "../vocabulary";

// Ported from JsonProfileTest.kt. The format reads JSON as RFC 8259 narrowed by I-JSON (RFC 7493): strict numbers, no
// duplicate member names, valid UTF-8, no unpaired surrogates, no byte-order mark.

const id = PLACEHOLDER_ID;

function file(
  o: { version?: string; offset?: string; extra?: string } = {},
): string {
  return (
    `{"formatVersion":${o.version ?? "1"},"seed":"1","sources":[{"type":"library","id":"${id}"}],` +
    `"timing":{"broadcastDay":{"utcOffsetMinutes":${o.offset ?? "0"}}}${o.extra ?? ""}}`
  );
}

function assertInvalid(text: string): void {
  expect([text, readRulesText(text).kind]).toEqual([text, "invalid"]);
}

function assertOk(text: string): void {
  expect([text, readRulesText(text).kind]).toEqual([text, "ok"]);
}

describe("JsonProfile", () => {
  it("anIntegerFieldTakesOnlyStrictJsonIntegers", () => {
    assertOk(file({ offset: "0" }));
    assertOk(file({ offset: "-300" }));
    const bad = [
      "01",
      "00",
      "+5",
      "1e2",
      "1E2",
      "1.0",
      "-0",
      "0.0",
      "NaN",
      "Infinity",
      "-Infinity",
      "0x10",
    ];
    for (const offset of bad) assertInvalid(file({ offset }));
  });

  it("theVersionTakesOnlyAStrictJsonInteger", () => {
    for (const bad of ["01", "+1", "1.0", "1e0", "NaN", "-0", "0"]) {
      assertInvalid(file({ version: bad }));
    }
  });

  it("otherIntegerFieldsAreStrictToo", () => {
    for (const bad of ["01", "2.0", "+2", "2e0"]) {
      const text = file().replace(
        '"broadcastDay"',
        `"blockLength":${bad},"broadcastDay"`,
      );
      assertInvalid(text);
    }
    const years = file().replace(
      `"type":"library","id":"${id}"`,
      '"type":"yearRange","from":1990,"to":0200',
    );
    assertInvalid(years);
  });

  it("aNumberAnywhereMustBeValidJson", () => {
    for (const bad of [
      "NaN",
      "Infinity",
      "-Infinity",
      "01",
      "+5",
      "1.",
      ".5",
      "0x1",
    ]) {
      assertInvalid(file({ extra: `,"note":${bad}` }));
      assertInvalid(file({ extra: `,"note":[${bad}]` }));
    }
  });

  it("validJsonNumbersInUnknownFieldsAreKept", () => {
    for (const good of [
      "0",
      "1.5",
      "1e2",
      "-1.25E-3",
      "123456789012345678901234567890",
    ]) {
      const rules = readOk(file({ extra: `,"note":${good}` }));
      const written = JSON.parse(writeRules(rules)) as Record<string, unknown>;
      // A parser may re-encode a number (1e2 as 100.0): the value is kept, not the spelling.
      expect([good, Number(written.note)]).toEqual([good, Number(good)]);
    }
  });

  it("aDuplicateMemberNameIsInvalidAtAnyLevel", () => {
    assertInvalid(file({ extra: ',"seed":"2"' }));
    assertInvalid(
      file().replace('"type":"library"', '"type":"library","type":"library"'),
    );
    assertInvalid(
      file().replace(
        '"utcOffsetMinutes":0',
        '"utcOffsetMinutes":0,"utcOffsetMinutes":0',
      ),
    );
    assertInvalid(file({ extra: ',"note":{"a":1,"b":{"c":1,"c":2}}' }));
    assertInvalid(file({ extra: ',"note":[{"a":1,"a":1}]' }));
  });

  it("namesThatDecodeToTheSameKeyAreDuplicates", () => {
    assertInvalid(file({ extra: ',"note":1,"\\u006eote":2' }));
    assertInvalid(file({ extra: ',"\\u00e9":1,"\u00e9":2' }));
    assertInvalid(file({ extra: ',"a\\/b":1,"a/b":2' }));
  });

  it("theSameNameInDifferentObjectsIsFine", () => {
    const extra = ',"note":{"a":1},"other":{"a":2},"list":[{"a":1},{"a":1}]';
    assertOk(file({ extra }));
  });

  it("aDuplicateNameInANewerFileIsStillInvalid", () => {
    assertInvalid(file({ version: "2", extra: ',"note":1,"note":2' }));
  });

  it("aKeyWithAnEscapedQuoteOrBackslashIsReadCorrectly", () => {
    assertOk(file({ extra: ',"a\\\\":1,"a\\"":2,"a":3' }));
    assertInvalid(file({ extra: ',"a\\\\":1,"a\\\\":2' }));
  });

  it("aByteOrderMarkIsInvalid", () => {
    const bom = String.fromCharCode(0xfeff);
    assertInvalid(bom + file());
    assertInvalid(bom + file({ version: "2" }));
  });

  it("bytesAreDecodedAsStrictUtf8", () => {
    const encode = (text: string) => new TextEncoder().encode(text);
    expect(readRulesBytes(encode(file())).kind).toBe("ok");
    const bom = Uint8Array.from([0xef, 0xbb, 0xbf, ...encode(file())]);
    expect(readRulesBytes(bom).kind).toBe("invalid");
    const badBytes = encode(file({ extra: ',"note":"x"' }));
    const broken = Uint8Array.from(badBytes);
    broken[badBytes.length - 3] = 0xc3;
    broken[badBytes.length - 2] = 0x28;
    expect(readRulesBytes(broken).kind).toBe("invalid");
    const surrogate = [0xed, 0xa0, 0x80];
    const head = encode(file({ extra: ',"note":"' }).slice(0, -1));
    expect(
      readRulesBytes(Uint8Array.from([...head, ...surrogate, ...encode('"}')]))
        .kind,
    ).toBe("invalid");
  });

  it("bytesOverTheLimitAreRejectedBeforeDecoding", () => {
    const result = readRulesBytes(
      new Uint8Array(RULES_LIMITS.MAX_BYTES + 1).fill(0xff),
    );
    expect(result.kind).toBe("invalid");
    if (result.kind === "invalid") {
      expect(result.reason).toContain("256 KiB");
    }
  });

  it("bytesAndTextGiveTheSameResultForValidFiles", () => {
    for (const [name, text] of ExampleFiles.valid) {
      expect([name, readRulesBytes(new TextEncoder().encode(text))]).toEqual([
        name,
        readRulesText(text),
      ]);
    }
  });
});
