import {
  cacheKeyOf,
  MAX_LINE_CHARS,
  mediaUrisOf,
  resolveUri,
  variantOf,
} from "./hlsWarm";

const variantUriOf = (text: string): string | null =>
  variantOf(text)?.uri ?? null;

// What the neighbour's byte warm-up reads of the server's own playlists: the first variant of the master, then the init segment and the
// first segment of that variant's media playlist. Pure; the text is the server's, so anything odd is "none", never a throw.

const MASTER = [
  "#EXTM3U",
  "#EXT-X-VERSION:6",
  '#EXT-X-STREAM-INF:BANDWIDTH=2000000,CODECS="avc1.640028,mp4a.40.2"',
  "main.m3u8?MediaSourceId=abc&PlaySessionId=p1",
  '#EXT-X-STREAM-INF:BANDWIDTH=900000,CODECS="avc1.640028"',
  "low.m3u8?MediaSourceId=abc",
].join("\n");

const MEDIA = [
  "#EXTM3U",
  "#EXT-X-VERSION:6",
  "#EXT-X-TARGETDURATION:6",
  '#EXT-X-MAP:URI="-1.mp4?runtimeTicks=0"',
  "#EXTINF:6.0,",
  "0.mp4?runtimeTicks=0&actualSegmentLengthTicks=60000000",
  "#EXTINF:6.0,",
  "1.mp4?runtimeTicks=60000000",
  "#EXT-X-ENDLIST",
].join("\n");

describe("variantUriOf", () => {
  it("is the URI line after the first stream tag", () => {
    expect(variantUriOf(MASTER)).toBe(
      "main.m3u8?MediaSourceId=abc&PlaySessionId=p1",
    );
  });

  it("is none for a playlist with no variant, or a tag with nothing after it", () => {
    expect(variantUriOf("#EXTM3U\n")).toBeNull();
    expect(variantUriOf("#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1")).toBeNull();
    expect(variantUriOf("")).toBeNull();
  });

  it("skips comments and blank lines between the tag and its URI, and reads CRLF text", () => {
    expect(
      variantUriOf(
        "#EXTM3U\r\n#EXT-X-STREAM-INF:BANDWIDTH=1\r\n# a comment\r\n\r\nv.m3u8\r\n",
      ),
    ).toBe("v.m3u8");
  });
});

describe("variantOf", () => {
  it("carries the first variant's BANDWIDTH, or none", () => {
    expect(variantOf(MASTER)).toEqual({
      uri: "main.m3u8?MediaSourceId=abc&PlaySessionId=p1",
      bandwidth: 2000000,
    });
    expect(variantOf('#EXT-X-STREAM-INF:CODECS="x"\nv.m3u8')).toEqual({
      uri: "v.m3u8",
      bandwidth: null,
    });
    expect(
      variantOf("#EXT-X-STREAM-INF:AVERAGE-BANDWIDTH=5,BANDWIDTH=7\nv.m3u8")
        ?.bandwidth,
    ).toBe(7);
  });
});

describe("mediaUrisOf", () => {
  it("is the map's URI and the first segment's", () => {
    expect(mediaUrisOf(MEDIA)).toEqual({
      init: "-1.mp4?runtimeTicks=0",
      firstSegment: "0.mp4?runtimeTicks=0&actualSegmentLengthTicks=60000000",
      targetSeconds: 6,
    });
  });

  it("has no init when there is no map, and no segment when there is no segment", () => {
    expect(mediaUrisOf("#EXTM3U\n#EXTINF:6.0,\n0.ts\n")).toEqual({
      init: null,
      firstSegment: "0.ts",
      targetSeconds: null,
    });
    expect(mediaUrisOf("#EXTM3U\n")).toEqual({
      init: null,
      firstSegment: null,
      targetSeconds: null,
    });
  });

  it("reads the map's URI only when it is quoted as the standard says", () => {
    expect(
      mediaUrisOf(
        '#EXT-X-MAP:BYTERANGE="1@0",URI="init.mp4"\n#EXTINF:1,\ns.mp4',
      ).init,
    ).toBe("init.mp4");
    expect(
      mediaUrisOf("#EXT-X-MAP:URI=init.mp4\n#EXTINF:1,\ns.mp4").init,
    ).toBeNull();
  });
});

describe("resolveUri and cacheKeyOf", () => {
  const base = "https://media.example/Videos/abc/master.m3u8?a=1";

  it("resolves a relative reference against the playlist's URL", () => {
    expect(resolveUri("main.m3u8?x=1", base)).toBe(
      "https://media.example/Videos/abc/main.m3u8?x=1",
    );
  });

  it("keeps an absolute one, and gives none for one that cannot be resolved", () => {
    expect(resolveUri("https://media.example/Videos/abc/0.mp4", base)).toBe(
      "https://media.example/Videos/abc/0.mp4",
    );
    expect(resolveUri("1http://x/y", base)).toBeNull();
    expect(resolveUri("main.m3u8", "not a url")).toBeNull();
  });

  // RFC 3986 section 5.4 (the project's own resolver: the global URL is never consulted, as in the transport).
  it.each([
    ["g", "https://media.example/Videos/abc/g"],
    ["./g", "https://media.example/Videos/abc/g"],
    ["g/", "https://media.example/Videos/abc/g/"],
    ["/g", "https://media.example/g"],
    ["//other.example/g", "https://other.example/g"],
    ["?y=2", "https://media.example/Videos/abc/master.m3u8?y=2"],
    ["g?y=2", "https://media.example/Videos/abc/g?y=2"],
    ["", "https://media.example/Videos/abc/master.m3u8?a=1"],
    ["../g", "https://media.example/Videos/g"],
    ["../../g", "https://media.example/g"],
    ["../../../g", "https://media.example/g"],
    ["g/./h/../i", "https://media.example/Videos/abc/g/i"],
    ["../../../../g", "https://media.example/g"],
    ["http://x.example/a/./b/../c?q=1", "http://x.example/a/c?q=1"],
    [
      "main.m3u8?MediaSourceId=a&PlaySessionId=b",
      "https://media.example/Videos/abc/main.m3u8?MediaSourceId=a&PlaySessionId=b",
    ],
  ])("resolves %j to %s", (reference, expected) => {
    expect(resolveUri(reference, base)).toBe(expected);
  });

  it("does not use the global URL, whose polyfill is regex-based", () => {
    const Real = globalThis.URL;
    (globalThis as { URL: unknown }).URL = class {
      constructor() {
        throw new Error("must not be used");
      }
    };
    try {
      expect(resolveUri("0.mp4?x=1", base)).toBe(
        "https://media.example/Videos/abc/0.mp4?x=1",
      );
      expect(cacheKeyOf("https://MEDIA.example:443/a/../b")).toBe(
        "https://media.example/b",
      );
    } finally {
      (globalThis as { URL: unknown }).URL = Real;
    }
  });

  it("a reference longer than a line is none", () => {
    expect(resolveUri("a".repeat(MAX_LINE_CHARS + 1), base)).toBeNull();
  });

  it("the key of a URL is its normal form, so the same address written two ways is one key", () => {
    expect(cacheKeyOf("https://MEDIA.example:443/Videos/abc/0.mp4?x=1")).toBe(
      cacheKeyOf("https://media.example/Videos/abc/0.mp4?x=1"),
    );
    expect(cacheKeyOf("not a url")).toBe("not a url");
  });
});

describe("the parsers on hostile text (linear, with a time limit)", () => {
  const timed = (run: () => unknown): number => {
    const t0 = Date.now();
    run();
    return Date.now() - t0;
  };

  it("a playlist of 100000 #EXTINF lines is read in one pass (no slice per line)", () => {
    const media =
      "#EXTM3U\n" + "#EXTINF:6.0,\n#EXT-X-DISCONTINUITY\n".repeat(100_000);
    expect(timed(() => mediaUrisOf(media))).toBeLessThan(500);
    expect(mediaUrisOf(media)).toEqual({
      init: null,
      firstSegment: null,
      targetSeconds: null,
    });
  });

  it("a very long #EXT-X-MAP line is skipped before any regex", () => {
    const long =
      '#EXT-X-MAP:BYTERANGE="' + "1@0,".repeat(2_000_000) + 'URI="x"';
    const media = `#EXTM3U\n${long}\n#EXTINF:1,\ns.mp4\n`;
    expect(timed(() => mediaUrisOf(media))).toBeLessThan(500);
    expect(mediaUrisOf(media)).toEqual({
      init: null,
      firstSegment: "s.mp4",
      targetSeconds: null,
    });
  });

  it("a segment line longer than a line is none, and the read stops there", () => {
    const media = `#EXTINF:1,\n${"s".repeat(MAX_LINE_CHARS + 1)}\n#EXTINF:1,\nok.mp4\n`;
    expect(mediaUrisOf(media).firstSegment).toBeNull();
  });

  it("stops at the first segment: a map after it is not the init, and later lines are never read", () => {
    expect(
      mediaUrisOf('#EXTINF:1,\na.mp4\n#EXT-X-MAP:URI="late.mp4"\n').init,
    ).toBeNull();
  });

  it("a master with a very long stream tag or URI line is skipped", () => {
    const master = `#EXTM3U\n#EXT-X-STREAM-INF:${"x".repeat(MAX_LINE_CHARS + 1)}\n#EXT-X-STREAM-INF:BANDWIDTH=1\nv.m3u8\n`;
    expect(variantUriOf(master)).toBe("v.m3u8");
    expect(
      variantUriOf(
        `#EXT-X-STREAM-INF:BANDWIDTH=1\n${"v".repeat(MAX_LINE_CHARS + 1)}\n`,
      ),
    ).toBeNull();
  });
});
