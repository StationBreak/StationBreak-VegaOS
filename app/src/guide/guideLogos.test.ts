// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import {
  failure,
  itemId,
  ok,
  type ItemLogo,
  type MediaServer,
  type Session,
} from "@stationbreak/core";
import { base64FromBytes } from "../keystore/blobCodec";
import { createGuideLogos, LOGO_CACHE_CAP, LOGO_HEIGHT_PX } from "./guideLogos";

// The guide's logos: fetched with the signed-in session, kept per account, and never handed to another. Synthetic ids and bytes.

// A PNG's signature and IHDR, claiming `width` x `height`: all the logos read of it.
const png = (width: number, height: number): Uint8Array => {
  const bytes = new Uint8Array(24);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13]);
  bytes.set([0x49, 0x48, 0x44, 0x52], 12);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return bytes;
};
const PNG = png(400, 150);
const PNG_LOGO = {
  uri: `data:image/png;base64,${base64FromBytes(PNG)}`,
  width: 400,
  height: 150,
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
  let answer: "bytes" | "text" | "failure" | "throws" = "bytes";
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
              : ok(answer === "text" ? Uint8Array.from([60, 104]) : PNG),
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
    expect(await pending).toEqual(PNG_LOGO);
    expect(t.logos.cached(logo(1))).toEqual(PNG_LOGO);
    expect(await t.logos.load(logo(1))).toEqual(PNG_LOGO);
    expect(t.asked).toHaveLength(1);
  });

  test("two askers share one request", async () => {
    const t = setup();
    const a = t.logos.load(logo(1));
    const b = t.logos.load(logo(1));
    t.flush();
    expect(await a).toEqual(PNG_LOGO);
    expect(await b).toEqual(PNG_LOGO);
    expect(t.asked).toHaveLength(1);
  });

  test("no session, a refusal, a throw or bytes that are no image are no logo, and are not kept", async () => {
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
    expect(await again).toEqual(PNG_LOGO);
    expect(t.asked).toHaveLength(4);
  });

  test("a picture that claims more than a logo is, or states no size, is not drawn or downloaded again", async () => {
    for (const bytes of [
      png(4096, 100),
      png(100, 600),
      png(2048, 500),
      png(0, 10),
      png(400, 150).slice(0, 20),
    ]) {
      let asked = 0;
      const server: Pick<MediaServer, "logo"> = {
        logo: () => {
          asked++;
          return Promise.resolve(ok(bytes));
        },
      };
      const logos = createGuideLogos(server, {
        current: () => session("u1"),
      });
      expect(await logos.load(logo(1))).toBeNull();
      expect(logos.cached(logo(1))).toBeNull();
      expect(await logos.load(logo(1))).toBeNull();
      expect(asked).toBe(1);
    }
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
    expect(t.logos.cached(logo(0))).toEqual(PNG_LOGO);
    const extra = t.logos.load(logo(LOGO_CACHE_CAP));
    t.flush();
    await extra;
    expect(t.logos.cached(logo(0))).toEqual(PNG_LOGO);
    expect(t.logos.cached(logo(1))).toBeNull();
    expect(t.logos.cached(logo(LOGO_CACHE_CAP))).toEqual(PNG_LOGO);
  });
});
