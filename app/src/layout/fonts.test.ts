import { createHash } from "crypto";
import { readFileSync, readdirSync } from "fs";
import { join } from "path";
import { SET_FONT_FILES } from "./setType";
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
    for (const family of Object.keys({ ...FONT_FILES, ...SET_FONT_FILES })) {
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
      "Jost-Regular.ttf":
        "c369712dfdfa0c077f9dfa1a13a6aa0f8ea3e74e1e7f13f6b7343cb62d992468",
      "Jost-Medium.ttf":
        "28c6b2ea389de00ae394ced923dea595583cf7e2e4639d46de926443fb2f241d",
      "Jost-SemiBold.ttf":
        "bdcbb3e267b10ee9263ac05ed021c97698cbde97e3613b1fb457e0a290f56c96",
      "Jost-Bold.ttf":
        "dbc0f62fa0fd28db503db250c522dfe485fa92534145ddf54090310a4d2043cf",
      "Jost-ExtraBold.ttf":
        "bd5fbbe63558accdb59de76f111176de3ec047378a3ad6e9b52242c0a76c445f",
      "PlusJakartaSans-Regular.ttf":
        "112b251fc8dc38ae2ad6c1852887f7c328030de5907110b36efa1cb658a54ed0",
      "PlusJakartaSans-Medium.ttf":
        "71792e14e0cddabe8c841adcf19af2d6d9ba15d601fadcee85b628f2fdebc32e",
      "PlusJakartaSans-SemiBold.ttf":
        "78bd7ed588a552787563ed38b7b0d22442daf847531f04889368a51e0c450156",
      "PlusJakartaSans-Bold.ttf":
        "1231e9a017c81509c68f6bdbf520535248f71c9e7515c5d92d1b5c164c93d6eb",
      "PlusJakartaSans-ExtraBold.ttf":
        "c8d553a7956de3bf2e329bfb1692c96b5735ac7a65b711331705c36b598f0c87",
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
