// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import {
  SpkiPin,
  certificateEvidence,
  spkiPin,
  spkiPinFromHex,
} from "../certificates";

/** Kotlin's `ByteArray(SpkiPin.SIZE) { it.toByte() }`: 0x00, 0x01 ... 0x1F. */
function numberedBytes(): Uint8Array {
  const bytes = new Uint8Array(SpkiPin.SIZE);
  for (let index = 0; index < bytes.length; index++) {
    bytes[index] = index;
  }
  return bytes;
}

describe("SpkiPinTest", () => {
  const bytes = numberedBytes();

  test("isExactlyThirtyTwoBytes", () => {
    expect(() => spkiPin(new Uint8Array(31))).toThrow();
    expect(() => spkiPin(new Uint8Array(33))).toThrow();
  });

  test("comparesByContent", () => {
    expect(spkiPin(bytes).equals(spkiPin(bytes.slice()))).toBe(true);
    expect(spkiPin(bytes).hashCode()).toBe(spkiPin(bytes.slice()).hashCode());
    expect(spkiPin(bytes).equals(spkiPin(new Uint8Array(SpkiPin.SIZE)))).toBe(
      false,
    );
    expect(spkiPin(bytes).matches(spkiPin(bytes.slice()))).toBe(true);
    expect(spkiPin(bytes).matches(spkiPin(new Uint8Array(SpkiPin.SIZE)))).toBe(
      false,
    );
  });

  test("aChangeToTheCallersArrayDoesNotChangeThePin", () => {
    const mine = bytes.slice();
    const pin = spkiPin(mine);
    mine[0] = 99;
    expect(pin.equals(spkiPin(bytes))).toBe(true);
    pin.toByteArray()[1] = 99;
    expect(pin.equals(spkiPin(bytes))).toBe(true);
  });

  test("hexIsSixtyFourUpperCaseDigitsAndRoundTrips", () => {
    const hex = spkiPin(bytes).hex;
    expect(hex.length).toBe(64);
    expect(hex).toBe(
      "000102030405060708090A0B0C0D0E0F101112131415161718191A1B1C1D1E1F",
    );
    expect(spkiPinFromHex(hex)).toEqual(spkiPin(bytes));
    expect(spkiPinFromHex(hex.toLowerCase())).toEqual(spkiPin(bytes));
  });

  test("badHexIsNull", () => {
    expect(spkiPinFromHex("")).toBeNull();
    expect(spkiPinFromHex("00")).toBeNull();
    expect(spkiPinFromHex("zz".repeat(SpkiPin.SIZE))).toBeNull();
    expect(spkiPinFromHex("00".repeat(SpkiPin.SIZE) + "0")).toBeNull();
  });

  test("toStringShowsNothingOfThePin", () => {
    expect(spkiPin(bytes).toString()).toBe("SpkiPin(***)");
  });

  test("toByteArrayGivesTheBytes", () => {
    expect(spkiPin(bytes).toByteArray()).toEqual(bytes);
  });
});

describe("CertificateEvidenceTest", () => {
  const pin = spkiPin(new Uint8Array(SpkiPin.SIZE).fill(7));

  test("toStringHoldsNoCertificateData", () => {
    const evidence = certificateEvidence(pin, true, 1234n, 7654n);
    expect(evidence.toString()).toBe("CertificateEvidence(***)");
  });

  test("comparesByValue", () => {
    const a = certificateEvidence(pin, true, 1n, 2n);
    expect(
      a.equals(
        certificateEvidence(
          spkiPin(new Uint8Array(SpkiPin.SIZE).fill(7)),
          true,
          1n,
          2n,
        ),
      ),
    ).toBe(true);
    expect(a.equals(certificateEvidence(pin, false, 1n, 2n))).toBe(false);
  });
});
