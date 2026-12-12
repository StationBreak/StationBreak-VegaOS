// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { crc32, crc32Update } from "../crc32";

describe("crc32", () => {
  it("is the CRC-32 of the standard check string", () => {
    expect(crc32("123456789")).toBe(0xcbf43926);
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
    expect(crc32("")).toBe(0);
  });

  it("goes on from what came before", () => {
    expect(crc32Update(crc32("12345"), "6789")).toBe(crc32("123456789"));
  });

  it("takes a code unit above 255 as two bytes", () => {
    expect(crc32("Ā")).toBe(crc32(new Uint8Array([0, 1])));
  });
});
