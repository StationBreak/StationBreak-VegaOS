// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { decodeUtf8Strict } from "../utf8";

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
