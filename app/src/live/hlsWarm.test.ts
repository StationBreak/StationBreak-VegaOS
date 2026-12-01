import { cacheKeyOf, mediaUrisOf, resolveUri, variantUriOf } from "./hlsWarm";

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

describe("mediaUrisOf", () => {
  it("is the map's URI and the first segment's", () => {
    expect(mediaUrisOf(MEDIA)).toEqual({
      init: "-1.mp4?runtimeTicks=0",
      firstSegment: "0.mp4?runtimeTicks=0&actualSegmentLengthTicks=60000000",
    });
  });

  it("has no init when there is no map, and no segment when there is no segment", () => {
    expect(mediaUrisOf("#EXTM3U\n#EXTINF:6.0,\n0.ts\n")).toEqual({
      init: null,
      firstSegment: "0.ts",
    });
    expect(mediaUrisOf("#EXTM3U\n")).toEqual({
      init: null,
      firstSegment: null,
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
    expect(resolveUri("http://[bad", base)).toBeNull();
  });

  it("the key of a URL is its normal form, so the same address written two ways is one key", () => {
    expect(cacheKeyOf("https://MEDIA.example:443/Videos/abc/0.mp4?x=1")).toBe(
      cacheKeyOf("https://media.example/Videos/abc/0.mp4?x=1"),
    );
    expect(cacheKeyOf("not a url")).toBe("not a url");
  });
});
