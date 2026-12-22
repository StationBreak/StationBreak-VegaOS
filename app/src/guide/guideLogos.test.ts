// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
declare const Buffer: {
  from(bytes: Uint8Array): { toString(encoding: "base64"): string };
};
import {
  failure,
  itemId,
  ok,
  type ItemLogo,
  type MediaServer,
  type Session,
} from "@stationbreak/core";
import { createGuideLogos, LOGO_CACHE_CAP, LOGO_HEIGHT_PX } from "./guideLogos";

// The guide's logos: fetched with the signed-in session, kept per account, and never handed to another. Synthetic ids and bytes.

// A PNG header: signature, IHDR, then the size.
const png = (width: number, height = 100) =>
  Uint8Array.from([
    0x89,
    0x50,
    0x4e,
    0x47,
    13,
    10,
    26,
    10,
    0,
    0,
    0,
    13,
    0x49,
    0x48,
    0x44,
    0x52,
    0,
    0,
    width >> 8,
    width & 255,
    0,
    0,
    height >> 8,
    height & 255,
  ]);
const PNG = png(300);
const PICTURE = {
  uri: `data:image/png;base64,${Buffer.from(PNG).toString("base64")}`,
  width: 300,
  height: 100,
};
const logo = (n: number): ItemLogo => ({
  owner: itemId(`0123456789abcdef0123456789abc${String(n).padStart(3, "0")}`),
  tag: `tag${n}`,
});
const session = (user: string): Session =>
  ({
    server: { id: { value: "srv" } },
    userId: { value: user },
  }) as unknown as Session;

function setup() {
  const held = { now: session("u1") as Session | null };
  const asked: ItemLogo[] = [];
  let release: Array<() => void> = [];
  let answer: "bytes" | "text" | "failure" | "throws" | Uint8Array = "bytes";
  const server: Pick<MediaServer, "logo"> = {
    logo: (_s, l, height) => {
      asked.push(l);
      expect(height).toBe(LOGO_HEIGHT_PX);
      if (answer === "throws") return Promise.reject(new Error("boom"));
      return new Promise((resolve) => {
        release.push(() =>
          resolve(
            answer === "failure"
              ? failure({ kind: "NotFound", causes: [] })
              : ok(
                  answer instanceof Uint8Array
                    ? answer
                    : answer === "text"
                      ? Uint8Array.from([60, 104])
                      : PNG,
                ),
          ),
        );
      });
    },
  };
  const logos = createGuideLogos(server, { current: () => held.now });
  const flush = () => {
    const now = release;
    release = [];
    now.forEach((r) => r());
  };
  return {
    held,
    asked,
    logos,
    flush,
    set: (a: typeof answer) => {
      answer = a;
    },
  };
}

describe("createGuideLogos", () => {
  test("loads a logo as a data URI, then has it at once", async () => {
    const t = setup();
    expect(t.logos.cached(logo(1))).toBeNull();
    const pending = t.logos.load(logo(1));
    t.flush();
    expect(await pending).toEqual(PICTURE);
    expect(t.logos.cached(logo(1))).toEqual(PICTURE);
    expect(await t.logos.load(logo(1))).toEqual(PICTURE);
    expect(t.asked).toHaveLength(1);
  });

  test("two askers share one request", async () => {
    const t = setup();
    const a = t.logos.load(logo(1));
    const b = t.logos.load(logo(1));
    t.flush();
    expect(await a).toEqual(PICTURE);
    expect(await b).toEqual(PICTURE);
    expect(t.asked).toHaveLength(1);
  });

  test("no session, a refusal, a throw or bytes that are no usable image are no logo, and are not kept", async () => {
    const t = setup();
    t.held.now = null;
    expect(await t.logos.load(logo(1))).toBeNull();
    expect(t.asked).toHaveLength(0);
    t.held.now = session("u1");
    for (const kind of ["failure", "text", "throws"] as const) {
      t.set(kind);
      const pending = t.logos.load(logo(1));
      t.flush();
      expect(await pending).toBeNull();
      expect(t.logos.cached(logo(1))).toBeNull();
    }
    t.set("bytes");
    const again = t.logos.load(logo(1));
    t.flush();
    expect(await again).toEqual(PICTURE);
    expect(t.asked).toHaveLength(4);
  });

  test.each([
    ["too wide", 2049, 100],
    ["too tall", 100, 513],
    ["too many pixels", 2000, 501],
  ])(
    "a logo %s is refused, and not downloaded again",
    async (_name, width, height) => {
      const t = setup();
      t.set(png(width, height));
      const pending = t.logos.load(logo(1));
      t.flush();
      expect(await pending).toBeNull();
      expect(t.logos.cached(logo(1))).toBeNull();
      const again = t.logos.load(logo(1));
      t.flush();
      expect(await again).toBeNull();
      expect(t.asked).toHaveLength(1);
    },
  );

  test.each([
    [2048, 100],
    [100, 512],
    [2000, 500],
  ])("a logo of %i by %i is within the limits", async (width, height) => {
    const t = setup();
    t.set(png(width, height));
    const pending = t.logos.load(logo(1));
    t.flush();
    expect(await pending).toMatchObject({ width, height });
  });

  test("another account never sees a logo the first fetched", async () => {
    const t = setup();
    const first = t.logos.load(logo(1));
    t.flush();
    await first;
    t.held.now = session("u2");
    expect(t.logos.cached(logo(1))).toBeNull();
    t.held.now = null;
    expect(t.logos.cached(logo(1))).toBeNull();
    t.held.now = session("u1");
    expect(t.logos.cached(logo(1))).toBeNull();
  });

  test("a logo that arrives after the account left is not kept for the next", async () => {
    const t = setup();
    const late = t.logos.load(logo(1));
    t.held.now = session("u2");
    t.logos.cached(logo(9));
    t.flush();
    await late;
    expect(t.logos.cached(logo(1))).toBeNull();
  });

  test("keeps the last few, the least recently used going first", async () => {
    const t = setup();
    for (let n = 0; n < LOGO_CACHE_CAP; n++) {
      const p = t.logos.load(logo(n));
      t.flush();
      await p;
    }
    // Using the first makes the second the oldest.
    expect(t.logos.cached(logo(0))).toEqual(PICTURE);
    const extra = t.logos.load(logo(LOGO_CACHE_CAP));
    t.flush();
    await extra;
    expect(t.logos.cached(logo(0))).toEqual(PICTURE);
    expect(t.logos.cached(logo(1))).toBeNull();
    expect(t.logos.cached(logo(LOGO_CACHE_CAP))).toEqual(PICTURE);
  });
});
