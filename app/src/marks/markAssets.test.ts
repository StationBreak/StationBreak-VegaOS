import { createHash } from "crypto";
import { readFileSync, readdirSync } from "fs";
import { join } from "path";
import { MARK_ASSETS } from "./markAssets";
import { markKeyOf, markVariantOf } from "./markFiles";

// The bundled marks are exactly the files in channelmarks.sha256 (Fire's core/ui ChannelMarkManifestTest.kt): every
// file matches its hash, no file is missing from the manifest or from disk, and the counts and pixel sizes are Fire's.

const DIR = join(__dirname, "assets");
const MANIFEST_LINE =
  /^([0-9a-f]{64}) {2}(sl_\d{3}_[a-z0-9-]+(?:_mono)?_(?:32|48|64)dp\.png)$/;
const PIXELS: Readonly<Record<number, readonly [number, number]>> = {
  32: [64, 36],
  48: [96, 54],
  64: [128, 72],
};

const manifest = readFileSync(join(DIR, "channelmarks.sha256"), "utf8")
  .split("\n")
  .filter((line) => line !== "")
  .map((line) => {
    const match = MANIFEST_LINE.exec(line);
    if (match === null) throw new Error(`bad manifest line: ${line}`);
    return { hash: match[1], file: match[2] };
  });
const onDisk = readdirSync(DIR)
  .filter((f) => f.endsWith(".png"))
  .sort();

describe("the bundled channel marks", () => {
  it("has 113 marks times four files, all in the manifest and no others", () => {
    expect(manifest).toHaveLength(452);
    expect(new Set(manifest.map((m) => m.file)).size).toBe(452);
    expect(onDisk).toEqual(manifest.map((m) => m.file).sort());
    const keys = new Set(onDisk.map((f) => markKeyOf(f)));
    expect(keys.size).toBe(113);
  });

  it("has every file byte for byte as in the manifest", () => {
    const wrong = manifest.filter(
      ({ hash, file }) =>
        createHash("sha256")
          .update(readFileSync(join(DIR, file)))
          .digest("hex") !== hash,
    );
    expect(wrong.map((m) => m.file)).toEqual([]);
  });

  it("has the pixel sizes of the generator (96 by 54 and 128 by 72)", () => {
    for (const file of onDisk) {
      const bytes = readFileSync(join(DIR, file));
      expect(bytes.subarray(1, 4).toString("latin1")).toBe("PNG");
      const bucket = Number(/_(\d+)dp\.png$/.exec(file)?.[1]);
      expect([file, bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([
        file,
        ...PIXELS[bucket],
      ]);
    }
  });

  it("has a map that is exactly what the generator writes (not stale, not hand-edited)", async () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { generate } = require("../../scripts/gen-mark-assets") as {
      generate: () => Promise<string>;
    };
    expect(readFileSync(join(__dirname, "markAssets.ts"), "utf8")).toBe(
      await generate(),
    );
  });

  it("has every require under the key, variant and bucket its file name says", () => {
    const lines = readFileSync(join(__dirname, "markAssets.ts"), "utf8").split(
      "\n",
    );
    let key = "";
    let variant = "";
    const seen: string[] = [];
    for (const line of lines) {
      const k = /^ {2}"?([a-z0-9-]+)"?: \{$/.exec(line);
      if (k !== null) key = k[1];
      const v = /^ {4}(colour|mono): \{$/.exec(line);
      if (v !== null) variant = v[1];
      const r = /^ {6}(\d+): require\("\.\/assets\/([^"]+)"\),$/.exec(line);
      if (r === null) continue;
      const [, bucket, file] = r;
      expect(file).toMatch(
        new RegExp(
          `^sl_\\d{3}_${key}${variant === "mono" ? "_mono" : ""}_${bucket}dp\\.png$`,
        ),
      );
      seen.push(file);
    }
    expect(seen.sort()).toEqual(onDisk);
    expect(Object.keys(MARK_ASSETS)).toHaveLength(113);
  });
});
