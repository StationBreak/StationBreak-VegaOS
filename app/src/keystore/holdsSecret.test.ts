// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { b64, holdsSecret, utf8Bytes } from "./testing";

// The "no password anywhere" checks of tokenOnlyStorage.test.ts and noStorage.test.ts are only as good as this: it must find the secret in
// every spelling a store could write it, and not cry wolf. A made-up secret.

const SECRET = "synthetic-secret-value";
const bytes = (text: string) => utf8Bytes(text);

describe("holdsSecret", () => {
  it("finds it plain, as a decimal byte list, as hex and as base64", () => {
    expect(holdsSecret(`x ${SECRET} y`, SECRET)).toBe(true);
    expect(holdsSecret([...bytes(SECRET)].join(","), SECRET)).toBe(true);
    expect(
      holdsSecret(
        [...bytes(SECRET)].map((b) => b.toString(16).padStart(2, "0")).join(""),
        SECRET,
      ),
    ).toBe(true);
    expect(holdsSecret(b64(bytes(SECRET)), SECRET)).toBe(true);
  });

  it("finds it inside a larger base64 value at every alignment, and as base64url", () => {
    for (const lead of ["", "a", "ab", "abc"]) {
      const encoded = b64(bytes(`${lead}${SECRET}tail`));
      expect({
        lead,
        found: holdsSecret(`{"b":"${encoded}"}`, SECRET),
      }).toEqual({
        lead,
        found: true,
      });
    }
    const url = b64(bytes(`??${SECRET}>>`))
      .replace(/\+/g, "-")
      .replace(/\//g, "_");
    expect(holdsSecret(url, SECRET)).toBe(true);
  });

  it("does not find it where it is not", () => {
    expect(holdsSecret("nothing to see here", SECRET)).toBe(false);
    expect(holdsSecret(b64(bytes("some other long enough text")), SECRET)).toBe(
      false,
    );
    expect(holdsSecret("0123456789abcdef0123456789abcdef", SECRET)).toBe(false);
  });
});
