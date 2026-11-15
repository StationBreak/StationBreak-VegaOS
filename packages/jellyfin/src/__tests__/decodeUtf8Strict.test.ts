import { decodeUtf8Strict, passwordBody } from "../wire";

const bytes = (...b: number[]) => new Uint8Array(b);
// Node's decoder is the reference here (it honours `fatal`); the device's was the reason for decodeUtf8Strict.
const reference = (b: Uint8Array): string | null => {
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(b);
  } catch {
    return null;
  }
};

describe("decodeUtf8Strict", () => {
  it("decodes well-formed text like a fatal TextDecoder", () => {
    for (const text of [
      "",
      "synthetic-pw-1",
      "café",
      "€ 5",
      "日本語",
      "😀 ok",
      "﻿bom kept",
      "\u0000nul",
      "\u{10FFFF}",
    ]) {
      const b = new TextEncoder().encode(text);
      expect(decodeUtf8Strict(b)).toBe(text);
      expect(decodeUtf8Strict(b)).toBe(reference(b));
    }
  });

  it("refuses malformed bytes, as a fatal TextDecoder does", () => {
    const bad = [
      bytes(0x80),
      bytes(0xbf),
      bytes(0xc0, 0x80),
      bytes(0xc1, 0xbf),
      bytes(0xc2),
      bytes(0xc2, 0x41),
      bytes(0xe0, 0x80, 0x80),
      bytes(0xe0, 0x9f, 0xbf),
      bytes(0xed, 0xa0, 0x80),
      bytes(0xed, 0xbf, 0xbf),
      bytes(0xe2, 0x82),
      bytes(0xf0, 0x80, 0x80, 0x80),
      bytes(0xf0, 0x8f, 0xbf, 0xbf),
      bytes(0xf4, 0x90, 0x80, 0x80),
      bytes(0xf5, 0x80, 0x80, 0x80),
      bytes(0xff),
      bytes(0x61, 0xf0, 0x9f, 0x98),
    ];
    for (const b of bad) {
      expect(reference(b)).toBeNull();
      expect(decodeUtf8Strict(b)).toBeNull();
    }
  });

  it("agrees with a fatal TextDecoder on every 1- and 2-byte sequence", () => {
    for (let a = 0; a < 256; a++) {
      expect(decodeUtf8Strict(bytes(a))).toBe(reference(bytes(a)));
      for (let b = 0; b < 256; b++) {
        expect(decodeUtf8Strict(bytes(a, b))).toBe(reference(bytes(a, b)));
      }
    }
  });
});

describe("decodeUtf8Strict at the 3- and 4-byte boundaries", () => {
  it("agrees with a fatal TextDecoder for every lead E0-F4 and second byte, with valid and invalid tails", () => {
    for (let lead = 0xe0; lead <= 0xf4; lead++) {
      const tail = lead >= 0xf0 ? 2 : 1;
      for (let second = 0; second < 256; second++) {
        for (const fill of [0x80, 0xbf, 0x41]) {
          const b = new Uint8Array([lead, second, ...Array(tail).fill(fill)]);
          expect(decodeUtf8Strict(b)).toBe(reference(b));
        }
      }
    }
  });

  it("refuses a sequence cut short at any point, at the end or mid-string", () => {
    for (const whole of [
      [0xe2, 0x82, 0xac],
      [0xf0, 0x9f, 0x98, 0x80],
    ]) {
      for (let cut = 1; cut < whole.length; cut++) {
        const head = whole.slice(0, cut);
        expect(decodeUtf8Strict(new Uint8Array(head))).toBeNull();
        expect(decodeUtf8Strict(new Uint8Array([...head, 0x41]))).toBeNull();
      }
    }
  });
});

describe("passwordBody", () => {
  it("builds the body from the decoded password, and refuses malformed bytes", () => {
    expect(passwordBody("viewer", new TextEncoder().encode("pw é"))).toBe(
      '{"Username":"viewer","Pw":"pw é"}',
    );
    expect(passwordBody("viewer", bytes(0xc0, 0x80))).toBeNull();
  });
});
