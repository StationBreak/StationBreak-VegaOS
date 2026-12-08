// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The Vega manifest's required store icon: `icon = "@image/<file>"` in [package], a 512x512 PNG of at most 1 MB under assets/image
// (https://developer.amazon.com/docs/vega/2.0/manifest-package). The file is the Fire app's own listing icon, byte for byte
// (stationbreaktv store/icon-512.png at 07fbfd660, git blob id below): a changed icon is a deliberate change to this pin.

export {};
declare const __dirname: string;
const fs = jest.requireActual<{
  readFileSync(file: string): Uint8Array;
  readFileSync(file: string, encoding: "utf8"): string;
  statSync(file: string): { size: number };
}>("fs");
const path = jest.requireActual<{ join(...parts: string[]): string }>("path");
const crypto = jest.requireActual<{
  createHash(alg: string): {
    update(data: Uint8Array | string): {
      update(d: Uint8Array): { digest(enc: "hex"): string };
    };
  };
}>("crypto");

const appRoot = path.join(__dirname, "..");
const ICON_BLOB = "1aa9a8b1e9d35499b07fe3467f1f870e7118fc4d";

describe("the manifest's store icon", () => {
  const manifest = fs.readFileSync(path.join(appRoot, "manifest.toml"), "utf8");
  const packageBlock = manifest.slice(
    manifest.indexOf("[package]"),
    manifest.indexOf("[os.version]"),
  );
  const icon = [...packageBlock.matchAll(/^icon = "([^"]+)"/gm)].map(
    (m) => m[1],
  );

  it("names one icon under assets/image in the [package] table", () => {
    expect(icon).toEqual(["@image/icon_512.png"]);
    expect([...manifest.matchAll(/^icon\s*=/gm)]).toHaveLength(1);
  });

  it("the file exists, is a PNG of exactly 512x512, and is at most 1 MB", () => {
    const file = path.join(appRoot, "assets", "image", "icon_512.png");
    const bytes = fs.readFileSync(file);
    expect(Array.from(bytes.slice(0, 8))).toEqual([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ]);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    expect([view.getUint32(16), view.getUint32(20)]).toEqual([512, 512]);
    expect(fs.statSync(file).size).toBeLessThanOrEqual(1_000_000);
  });

  it("is the Fire listing icon, byte for byte (git blob id of store/icon-512.png at 07fbfd660)", () => {
    const bytes = fs.readFileSync(
      path.join(appRoot, "assets", "image", "icon_512.png"),
    );
    const blob = crypto
      .createHash("sha1")
      .update(`blob ${bytes.length}\0`)
      .update(bytes)
      .digest("hex");
    expect(blob).toBe(ICON_BLOB);
  });
});
