import { bytesFromBase64 } from "../keystore/blobCodec";
import { DOT, dotPixels, dotTileUri } from "./groundDots";

const CREAM = [0xf3, 0xee, 0xe3] as const;

describe("the halftone dot", () => {
  it("is a 1.6 radius dot of cream at 4.5% in the middle of a 12 tile, clear at the corners", () => {
    const px = dotPixels(12, CREAM);
    const at = (x: number, y: number) => [
      ...px.subarray((y * 12 + x) * 4, (y * 12 + x) * 4 + 4),
    ];
    // The four pixels around the middle are inside the dot (1.6 units: all but a sliver of each).
    for (const [x, y] of [
      [5, 5],
      [6, 5],
      [5, 6],
      [6, 6],
    ]) {
      const [r, g, b, a] = at(x, y);
      expect([r, g, b]).toEqual([...CREAM]);
      expect(a).toBeGreaterThanOrEqual(Math.round(0.045 * 255 * 0.9));
      expect(a).toBeLessThanOrEqual(Math.round(DOT.alpha * 255));
    }
    expect(at(0, 0)[3]).toBe(0);
    expect(at(11, 11)[3]).toBe(0);
    // The dot's area is pi r^2 of the tile's 144: all the alpha there is, in whole levels, is about that share.
    const total = px.reduce((sum, v, i) => (i % 4 === 3 ? sum + v : sum), 0);
    expect(total / (DOT.alpha * 255)).toBeCloseTo(Math.PI * 1.6 * 1.6, 0);
  });

  it("scales with the screen: the same dot in a bigger tile", () => {
    const total = (size: number) =>
      dotPixels(size, CREAM).reduce(
        (sum, v, i) => (i % 4 === 3 ? sum + v : sum),
        0,
      );
    // Area in pixels grows by the square of the scale; the total per unit area stays.
    expect(total(24) / 4).toBeCloseTo(total(12), -1);
  });

  it("is an RGBA PNG a decoder can read", () => {
    const uri = dotTileUri(12, CREAM);
    expect(uri.startsWith("data:image/png;base64,iVBORw0KGgo")).toBe(true);
    const bytes = bytesFromBase64(uri.split(",")[1])!;
    const be32 = (at: number) => new DataView(bytes.buffer).getUint32(at);
    expect(be32(16)).toBe(12); // width
    expect(be32(20)).toBe(12); // height
    expect(bytes[24]).toBe(8); // bit depth
    expect(bytes[25]).toBe(6); // RGBA
  });
});
