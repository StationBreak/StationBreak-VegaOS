import { imageMimeOf, imageSizeOf } from "../imageKind";

const ascii = (text: string): number[] => [...text].map((c) => c.charCodeAt(0));

describe("imageMimeOf", () => {
  test("names a PNG, JPEG, GIF and WebP by their first bytes", () => {
    expect(imageMimeOf(Uint8Array.from([0x89, ...ascii("PNG"), 1]))).toBe(
      "image/png",
    );
    expect(imageMimeOf(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0]))).toBe(
      "image/jpeg",
    );
    expect(imageMimeOf(Uint8Array.from(ascii("GIF89a")))).toBe("image/gif");
    expect(
      imageMimeOf(
        Uint8Array.from([...ascii("RIFF"), 1, 2, 3, 4, ...ascii("WEBP")]),
      ),
    ).toBe("image/webp");
  });

  test("is null for anything else, empty, short or text", () => {
    expect(imageMimeOf(new Uint8Array(0))).toBeNull();
    expect(imageMimeOf(Uint8Array.from([0x89, 0x50]))).toBeNull();
    expect(imageMimeOf(Uint8Array.from(ascii("<html>")))).toBeNull();
    expect(
      imageMimeOf(
        Uint8Array.from([...ascii("RIFF"), 1, 2, 3, 4, ...ascii("WAVE")]),
      ),
    ).toBeNull();
    expect(imageMimeOf(Uint8Array.from(ascii("RIFF")))).toBeNull();
  });
});

describe("imageSizeOf", () => {
  const bytes = (...parts: number[][]): Uint8Array =>
    Uint8Array.from(parts.flat());
  const pad = (n: number): number[] => Array<number>(n).fill(0);
  const size = { width: 640, height: 240 };

  test("reads a PNG's IHDR", () => {
    const png = bytes(
      [0x89],
      ascii("PNG"),
      [13, 10, 26, 10, 0, 0, 0, 13],
      ascii("IHDR"),
      [0, 0, 2, 128, 0, 0, 0, 240],
    );
    expect(imageSizeOf(png)).toEqual(size);
    expect(imageSizeOf(png.slice(0, 23))).toBeNull();
  });

  test("reads a GIF's screen size", () => {
    expect(imageSizeOf(bytes(ascii("GIF89a"), [128, 2, 240, 0]))).toEqual(size);
  });

  test("reads a JPEG's first frame, past the segments before it", () => {
    const jpeg = bytes(
      [0xff, 0xd8],
      [0xff, 0xe0, 0, 4, 1, 2],
      [0xff, 0xc4, 0, 3, 9],
      [0xff, 0xff],
      [0xc2, 0, 11, 8, 0, 240, 2, 128],
    );
    expect(imageSizeOf(jpeg)).toEqual(size);
    expect(imageSizeOf(bytes([0xff, 0xd8, 0xff, 0xe0, 0, 4, 1, 2]))).toBeNull();
  });

  test("reads each form of WebP", () => {
    const riff = (form: string, body: number[]): Uint8Array =>
      bytes(ascii("RIFF"), pad(4), ascii("WEBP"), ascii(form), pad(4), body);
    expect(
      imageSizeOf(riff("VP8X", [0, 0, 0, 0, 127, 2, 0, 239, 0, 0])),
    ).toEqual(size);
    // Lossless: width - 1 and height - 1, fourteen bits each, after a signature byte.
    const bits = 639 + 239 * 0x4000;
    expect(
      imageSizeOf(
        riff("VP8L", [
          0x2f,
          bits & 255,
          (bits >> 8) & 255,
          (bits >> 16) & 255,
          (bits >> 24) & 255,
        ]),
      ),
    ).toEqual(size);
    expect(
      imageSizeOf(riff("VP8 ", [0, 0, 0, 0x9d, 1, 0x2a, 128, 2, 240, 0])),
    ).toEqual(size);
    expect(imageSizeOf(riff("ABCD", pad(10)))).toBeNull();
  });

  test("is null for a size of nothing and for what is no image", () => {
    expect(imageSizeOf(bytes(ascii("GIF89a"), [0, 0, 1, 0]))).toBeNull();
    expect(imageSizeOf(bytes(ascii("<html>")))).toBeNull();
  });
});
