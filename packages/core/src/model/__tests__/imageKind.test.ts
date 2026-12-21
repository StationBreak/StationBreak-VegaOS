import { imageMimeOf } from "../imageKind";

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
