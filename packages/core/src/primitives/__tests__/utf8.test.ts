// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { runSync } from "../../engine/stepping";
import {
  decodeUtf8Strict,
  decodeUtf8StrictSteps,
  UTF8_STEP_BYTES,
} from "../utf8";

const encoder = new TextEncoder();

describe("decodeUtf8Strict", () => {
  it.each(["", "abc", "café", "日本語", "😀"])(
    "round trips %p",
    (text: string) => {
      expect(decodeUtf8Strict(encoder.encode(text))).toBe(text);
    },
  );

  it("rejects a stray continuation byte", () => {
    expect(decodeUtf8Strict(Uint8Array.from([0x80]))).toBeNull();
  });

  it("rejects an overlong form", () => {
    expect(decodeUtf8Strict(Uint8Array.from([0xc0, 0x80]))).toBeNull();
  });

  it("rejects a surrogate", () => {
    expect(decodeUtf8Strict(Uint8Array.from([0xed, 0xa0, 0x80]))).toBeNull();
  });

  it("rejects a code point past U+10FFFF", () => {
    expect(
      decodeUtf8Strict(Uint8Array.from([0xf4, 0x90, 0x80, 0x80])),
    ).toBeNull();
  });

  it("rejects a sequence that is cut short", () => {
    expect(decodeUtf8Strict(Uint8Array.from([0xe2, 0x82]))).toBeNull();
  });
});

describe("decodeUtf8StrictSteps", () => {
  // Plain text, two-, three- and four-byte characters, so a slice can end anywhere in a sequence.
  const big = encoder.encode("abcdé日本😀".repeat(9000));

  function labels(bytes: Uint8Array): {
    yields: string[];
    value: string | null;
  } {
    const steps = decodeUtf8StrictSteps(bytes);
    const yields: string[] = [];
    for (;;) {
      const next = steps.next();
      if (next.done === true) return { yields, value: next.value };
      yields.push(String(next.value));
    }
  }

  it("gives what decodeUtf8Strict gives, and the sync call is these steps run to the end", () => {
    const { value } = labels(big);
    expect(value).toBe(decodeUtf8Strict(big));
    expect(value).toBe(new TextDecoder().decode(big));
    expect(runSync(decodeUtf8StrictSteps(big))).toBe(value);
  });

  it("yields once every UTF8_STEP_BYTES bytes, so no step goes over one slice and a sequence", () => {
    const { yields } = labels(big);
    expect(new Set(yields)).toEqual(new Set(["utf8"]));
    expect(yields.length).toBeGreaterThanOrEqual(
      Math.floor(big.length / (UTF8_STEP_BYTES + 3)),
    );
    expect(yields.length).toBeLessThanOrEqual(
      Math.ceil(big.length / UTF8_STEP_BYTES),
    );
  });

  it("reads long ASCII runs whole, yielding at each slice", () => {
    const text = `${"a".repeat(3 * UTF8_STEP_BYTES)}é${"b".repeat(10_000)}`;
    const { yields, value } = labels(encoder.encode(text));
    expect(value).toBe(text);
    expect(yields).toHaveLength(3);
  });

  it("makes one string per ASCII run of a slice, not one per byte", () => {
    const text = `${"a".repeat(UTF8_STEP_BYTES - 1)}é${"b".repeat(UTF8_STEP_BYTES)}日c`;
    const bytes = encoder.encode(text);
    const made = jest.spyOn(String, "fromCharCode");
    const value = decodeUtf8Strict(bytes);
    // Runs of at most 4,096 bytes, cut at each slice and at each character that is not ASCII.
    const calls = made.mock.calls.length;
    made.mockRestore();
    expect(value).toBe(text);
    expect(calls).toBeLessThanOrEqual(12);
  });

  it.each([-1, 0, 1])(
    "reads a character %p bytes from the end of a slice",
    (off: number) => {
      const text = `${"a".repeat(UTF8_STEP_BYTES + off)}é日b`;
      expect(labels(encoder.encode(text)).value).toBe(text);
    },
  );

  it("a short input does not yield", () => {
    expect(labels(encoder.encode("café")).yields).toEqual([]);
  });

  it("rejects what decodeUtf8Strict rejects, past the first slice too", () => {
    const bad = Uint8Array.from([...big, 0xc0, 0x80]);
    expect(labels(bad).value).toBeNull();
    expect(decodeUtf8Strict(bad)).toBeNull();
    const cut = big.slice(0, big.length - 1);
    expect(labels(cut).value).toBe(decodeUtf8Strict(cut));
  });
});
