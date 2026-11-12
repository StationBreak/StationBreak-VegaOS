// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import {
  isBlank,
  isWhitespace,
  trimEndWhitespace,
  trimWhitespace,
} from "../kotlinText";
import { serverId, userId } from "../ids";
import { AccessToken, QuickConnectSecret } from "../secrets";

// Kotlin's Char.isWhitespace on the JVM is Character.isWhitespace || Character.isSpaceChar, so the no-break spaces
// count (confirmed on the JVM, issue #39: U+0020, U+00A0, U+2007, U+202F, U+200B give true, true, true, true, false).
const NO_BREAK_SPACES = [0x00a0, 0x2007, 0x202f];

describe("Kotlin whitespace", () => {
  test("the no-break spaces are whitespace, U+200B is not", () => {
    for (const code of [0x20, ...NO_BREAK_SPACES])
      expect(isWhitespace(code)).toBe(true);
    expect(isWhitespace(0x200b)).toBe(false);
    expect(isWhitespace(0xfeff)).toBe(false);
  });

  test.each(NO_BREAK_SPACES)(
    "U+%s alone is blank and trims at both ends",
    (code) => {
      const space = String.fromCharCode(code);
      expect(isBlank(space)).toBe(true);
      expect(isBlank(space + space)).toBe(true);
      expect(trimWhitespace(`${space}x${space}`)).toBe("x");
      expect(trimEndWhitespace(`${space}x${space}`)).toBe(`${space}x`);
    },
  );

  test.each(NO_BREAK_SPACES)(
    "an id or secret made only of U+%s is blank",
    (code) => {
      const blank = String.fromCharCode(code).repeat(3);
      expect(() => serverId(blank)).toThrow("A server ID can't be blank");
      expect(() => userId(blank)).toThrow("A user ID can't be blank");
      expect(() => new AccessToken(blank)).toThrow("A token can't be blank");
      expect(() => new QuickConnectSecret(blank)).toThrow(
        "A secret can't be blank",
      );
    },
  );
});
