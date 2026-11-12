// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { ExampleFiles } from "../../testing/exampleFiles";
import {
  minimalRules,
  readOk,
  textOf,
  withField,
} from "../../testing/rulesSupport";
import { writeRules } from "../writer";
import type { JsonValue } from "../strictJson";

// Ported from UnknownFieldsTest.kt. A JSON number in an extra field is `{ kind: "number", text }` here, which keeps its
// spelling.

const text = ExampleFiles.valid.get("forward-compat-extras.json") as string;
const rules = readOk(text);

const num = (spelling: string): JsonValue => ({
  kind: "number",
  text: spelling,
});

describe("UnknownFields", () => {
  it("keepsAnExtraFieldAtTheTopLevel", () => {
    const extra = rules.extras.get("futureTopLevel") as Map<string, JsonValue>;
    expect(extra.get("anything")).toEqual([num("1"), num("2"), num("3")]);
    expect(new Set(rules.extras.keys())).toEqual(new Set(["futureTopLevel"]));
  });

  it("keepsExtraFieldsInASourceAndAnExclusion", () => {
    expect(rules.sources[0].extras.get("futureSourceField")).toBe(true);
    expect(rules.exclusions?.[0]?.extras.get("futureExclusionField")).toBe("x");
  });

  it("keepsExtraFieldsInOrderingTimingAndTheBroadcastDay", () => {
    expect(rules.ordering?.extras.get("futureOrderingField")).toEqual(num("1"));
    expect(rules.timing.extras.get("futureTimingField")).toBeNull();
    expect(rules.timing.broadcastDay.extras.get("futureDayField")).toEqual([]);
  });

  it("keepsExtraFieldsInTheFillerAndItsSource", () => {
    const filler = rules.filler;
    expect(filler).not.toBeNull();
    expect(filler?.extras.get("futureFillerField")).toBe("y");
    expect(filler?.source?.extras.get("futureFillerSourceField")).toEqual(
      num("2"),
    );
  });

  it("writesEveryExtraFieldBackWithTheSameValue", () => {
    const original = JSON.parse(text) as unknown;
    const written = JSON.parse(writeRules(rules)) as unknown;
    expect(written).toEqual(original);
  });

  it("anExtraFieldDoesNotChangeWhatTheKnownFieldsSay", () => {
    const plain = readOk(textOf(minimalRules()));
    const withExtra = readOk(
      textOf(withField(minimalRules(), "note", "hello")),
    );
    expect(withExtra.sources).toEqual(plain.sources);
    expect(withExtra.seed).toBe(plain.seed);
    expect(withExtra.extras.get("note")).toBe("hello");
  });

  it("keepsExtraFieldsOfEveryJsonKindUnchanged", () => {
    const extras: Record<string, unknown> = {
      a: null,
      b: false,
      c: -12,
      d: "café \u{1F600}",
      e: { nested: [1.5] },
    };
    const input = { ...minimalRules(), ...extras };
    const written = JSON.parse(writeRules(readOk(textOf(input)))) as Record<
      string,
      unknown
    >;
    for (const [key, value] of Object.entries(extras)) {
      expect([key, written[key]]).toEqual([key, value]);
    }
  });
});
