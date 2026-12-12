import { createHash } from "crypto";
import { readFileSync, readdirSync } from "fs";
import { join } from "path";
import { FONT_FILES, guideFigures, guideText, manropeFor } from "./typography";

const DIR = join(__dirname, "../../assets/fonts");

function manifest(): Map<string, string> {
  const lines = readFileSync(join(DIR, "fonts.sha256"), "utf8")
    .split("\n")
    .filter((l) => l !== "");
  return new Map(lines.map((l) => [l.slice(66), l.slice(0, 64)]));
}

function sha256(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

describe("bundled fonts", () => {
  it("match the pinned hashes", () => {
    for (const [file, hash] of manifest()) {
      expect({ file, hash: sha256(join(DIR, file)) }).toEqual({ file, hash });
    }
  });

  it("lists every font and licence file in the folder", () => {
    const onDisk = [
      ...readdirSync(DIR).filter((f) => f.endsWith(".ttf")),
      ...readdirSync(join(DIR, "licenses")).map((f) => `licenses/${f}`),
    ].sort();
    expect([...manifest().keys()].sort()).toEqual(onDisk);
  });

  it("has one file per family, named as the family", () => {
    const files = new Set(manifest().keys());
    for (const family of Object.keys(FONT_FILES)) {
      expect(files.has(`${family}.ttf`)).toBe(true);
    }
  });

  it("keeps Fire's hashes", () => {
    const fire: Record<string, string> = {
      "Manrope-Regular.ttf":
        "2d9a9960fd191a7f1d9060768818074dd2b76ba84a64a35efd2c22bf39030903",
      "Manrope-Medium.ttf":
        "42133571c5f19b6d5ded5e3935a92c1dd40721fd8ca2529719eabfa58c123aec",
      "Manrope-SemiBold.ttf":
        "e80a2c37e47ec09bff5a9960257bf9001e87d5fb7bf35719ef4958763a0c70ac",
      "Manrope-Bold.ttf":
        "2da33eb378d59e6314ed7afdfa837cdcb60e41ac8b1f5d3c4909471b95fcf7d9",
      "SpaceMono-Bold.ttf":
        "405e73d41afb7e5906efce206a326af5c956f38e255f35421c260e861e599c59",
      "Ranchers-Regular.ttf":
        "19568aba8965664d1bc6f5a48c24d269c97501eed87af26b912f42b6e6f22adc",
    };
    const m = manifest();
    for (const [file, hash] of Object.entries(fire)) {
      expect(m.get(file)).toBe(hash);
    }
  });
});

describe("typography", () => {
  it("picks the Manrope file for a weight", () => {
    expect(manropeFor("400")).toBe("Manrope-Regular");
    expect(manropeFor("500")).toBe("Manrope-Medium");
    expect(manropeFor("600")).toBe("Manrope-SemiBold");
    expect(manropeFor("700")).toBe("Manrope-Bold");
    expect(manropeFor("800")).toBe("Manrope-Bold");
    expect(manropeFor("bold")).toBe("Manrope-Bold");
  });

  it("sets the family and never a fontWeight", () => {
    expect(guideText("600")).toEqual({ fontFamily: "Manrope-SemiBold" });
    expect(guideText()).toEqual({ fontFamily: "Manrope-Regular" });
  });

  it("asks for tabular figures only on figures", () => {
    expect(guideFigures("500")).toEqual({
      fontFamily: "Manrope-Medium",
      fontVariant: ["tabular-nums"],
    });
    expect(guideText("500")).not.toHaveProperty("fontVariant");
  });
});
