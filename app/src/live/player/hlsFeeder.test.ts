import {
  FeederError,
  parsePlaylist,
  resolveUrl,
  runFeeder,
  startSegmentIndex,
  type FeederFetch,
  type FeederSink,
  MAX_SEGMENT_DURATION_MS,
  MAX_SEGMENTS,
  MAX_PLAYLIST_LINES,
} from "./hlsFeeder";

const BASE = "http://test.invalid/s/master.m3u8";

const MASTER = `#EXTM3U
#EXT-X-VERSION:6
#EXT-X-STREAM-INF:BANDWIDTH=900000,CODECS="avc1.4d401e"
media.m3u8
`;

const MEDIA = `#EXTM3U
#EXT-X-VERSION:6
#EXT-X-TARGETDURATION:4
#EXT-X-MAP:URI="init.mp4"
#EXTINF:4.000000,
seg000.m4s
#EXTINF:4.000000,
seg001.m4s
#EXTINF:4.000000,
seg002.m4s
#EXTINF:2.500000,
seg003.m4s
#EXT-X-ENDLIST
`;

describe("resolveUrl", () => {
  it("resolves relative, root-relative, protocol-relative and absolute references", () => {
    expect(resolveUrl(BASE, "media.m3u8")).toBe(
      "http://test.invalid/s/media.m3u8",
    );
    expect(resolveUrl(BASE, "/x/y.ts")).toBe("http://test.invalid/x/y.ts");
    expect(resolveUrl(BASE, "//other.invalid/y.ts")).toBe(
      "http://other.invalid/y.ts",
    );
    expect(resolveUrl(BASE, "https://o.invalid/y.ts?a=1")).toBe(
      "https://o.invalid/y.ts?a=1",
    );
    expect(
      resolveUrl("http://h.invalid:8080/a/b/c.m3u8?x=1", "../d/e.ts?q=2"),
    ).toBe("http://h.invalid:8080/a/d/e.ts?q=2");
  });
});

describe("parsePlaylist", () => {
  it("refuses a playlist of too many lines before splitting it (crew:security review of #96)", () => {
    // Valid except for its length: unknown tags are ignored, so without the line cap this would parse as one segment.
    const tail = "#EXTINF:3.000000,\nseg0.mp4\n#EXT-X-ENDLIST";
    const padded = (comments: number) =>
      "#EXTM3U\n" + "#X-PAD\n".repeat(comments) + tail;
    expect(() =>
      parsePlaylist(
        padded(MAX_PLAYLIST_LINES),
        "http://test.invalid/s/media.m3u8",
      ),
    ).toThrow(FeederError);
    expect(
      parsePlaylist(
        padded(MAX_PLAYLIST_LINES - 10),
        "http://test.invalid/s/media.m3u8",
      ).kind,
    ).toBe("media");
  });

  it("reads a realistic long media playlist (about 1,700 segments with long query strings, ~1.4 MB)", () => {
    const query =
      "?MediaSourceId=0123456789abcdef0123456789abcdef&PlaySessionId=fedcba9876543210&VideoCodec=h264&AudioCodec=aac" +
      "&MaxAudioChannels=2&MaxWidth=1920&MaxHeight=1080&VideoBitrate=9808000&AudioBitrate=192000&SegmentContainer=mp4" +
      "&BreakOnNonKeyFrames=True&AllowVideoStreamCopy=false&AllowAudioStreamCopy=true&padding=" +
      "x".repeat(460);
    const lines = [
      "#EXTM3U",
      "#EXT-X-VERSION:7",
      "#EXT-X-TARGETDURATION:3",
      '#EXT-X-MAP:URI="hls1/main/-1.mp4' + query + '"',
    ];
    for (let i = 0; i < 1700; i++) {
      lines.push("#EXTINF:3.000000, nodesc");
      lines.push(`hls1/main/${i}.mp4${query}`);
    }
    lines.push("#EXT-X-ENDLIST");
    const text = lines.join("\n");
    expect(text.length).toBeGreaterThan(1_300_000);
    const parsed = parsePlaylist(
      text,
      "http://test.invalid/Videos/x/main.m3u8",
    );
    expect(parsed.kind).toBe("media");
    if (parsed.kind === "media") expect(parsed.segments).toHaveLength(1700);
  });

  it("reads a master playlist's first variant", () => {
    expect(parsePlaylist(MASTER, BASE)).toEqual({
      kind: "master",
      variantUrl: "http://test.invalid/s/media.m3u8",
    });
  });

  it("reads a media playlist: the init segment, then the segments in order with their lengths", () => {
    expect(parsePlaylist(MEDIA, "http://test.invalid/s/media.m3u8")).toEqual({
      kind: "media",
      initUrl: "http://test.invalid/s/init.mp4",
      segments: [
        { url: "http://test.invalid/s/seg000.m4s", durationMs: 4000 },
        { url: "http://test.invalid/s/seg001.m4s", durationMs: 4000 },
        { url: "http://test.invalid/s/seg002.m4s", durationMs: 4000 },
        { url: "http://test.invalid/s/seg003.m4s", durationMs: 2500 },
      ],
    });
  });

  it("copes with CRLF and a playlist with no init segment", () => {
    const text = "#EXTM3U\r\n#EXTINF:6,\r\na.ts\r\n";
    expect(parsePlaylist(text, BASE)).toEqual({
      kind: "media",
      initUrl: null,
      segments: [{ url: "http://test.invalid/s/a.ts", durationMs: 6000 }],
    });
  });

  it.each([
    ["not a playlist", "<html></html>"],
    ["no segments", "#EXTM3U\n#EXT-X-ENDLIST\n"],
    ["a byte range", "#EXTM3U\n#EXTINF:4,\n#EXT-X-BYTERANGE:100@0\na.ts\n"],
    [
      "encryption",
      '#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="k"\n#EXTINF:4,\na.ts\n',
    ],
    ["a segment with no length", "#EXTM3U\na.ts\n"],
    [
      "encryption hidden behind a METHOD=NONE inside another value",
      '#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="k?METHOD=NONE"\n#EXTINF:4,\na.ts\n',
    ],
    [
      "a key with NONE and more attributes",
      '#EXTM3U\n#EXT-X-KEY:METHOD=NONE,URI="k"\n#EXTINF:4,\na.ts\n',
    ],
    ["a key with no method", '#EXTM3U\n#EXT-X-KEY:URI="k"\n#EXTINF:4,\na.ts\n'],
    [
      "a key with an unterminated quote",
      '#EXTM3U\n#EXT-X-KEY:METHOD=NONE,URI="k\n#EXTINF:4,\na.ts\n',
    ],
    [
      "a map with a byte range",
      '#EXTM3U\n#EXT-X-MAP:URI="i.mp4",BYTERANGE="10@0"\n#EXTINF:4,\na.ts\n',
    ],
    [
      "a map whose URI only appears inside another attribute",
      '#EXTM3U\n#EXT-X-MAP:XURI="i.mp4"\n#EXTINF:4,\na.ts\n',
    ],
    ["a segment of Infinity seconds", "#EXTM3U\n#EXTINF:Infinity,\na.ts\n"],
    ["a segment of 1e999 seconds", "#EXTM3U\n#EXTINF:1e999,\na.ts\n"],
    ["a negative segment length", "#EXTM3U\n#EXTINF:-4,\na.ts\n"],
    ["a segment length with trailing text", "#EXTM3U\n#EXTINF:4abc,\na.ts\n"],
    [
      "a segment longer than the cap",
      `#EXTM3U\n#EXTINF:${MAX_SEGMENT_DURATION_MS / 1000 + 1},\na.ts\n`,
    ],
    ["a huge segment length", `#EXTM3U\n#EXTINF:${"9".repeat(40)},\na.ts\n`],
  ])("refuses %s as a format error", (_name, text) => {
    expect(() => parsePlaylist(text, BASE)).toThrow(FeederError);
    try {
      parsePlaylist(text, BASE);
    } catch (e) {
      expect((e as FeederError).kind).toBe("format");
    }
  });

  it("accepts the key tag that says no encryption, and a segment at exactly the cap", () => {
    const text = `#EXTM3U\n#EXT-X-KEY:METHOD=NONE\n#EXTINF:${MAX_SEGMENT_DURATION_MS / 1000}.000000,\na.ts\n`;
    expect(parsePlaylist(text, BASE)).toMatchObject({
      kind: "media",
      segments: [{ durationMs: MAX_SEGMENT_DURATION_MS }],
    });
  });

  it("reads the map's URI and an EXTINF title", () => {
    const text =
      '#EXTM3U\n#EXT-X-MAP:URI="i.mp4"\n#EXTINF:3.003,a title, with a comma\na.mp4\n';
    expect(parsePlaylist(text, BASE)).toEqual({
      kind: "media",
      initUrl: "http://test.invalid/s/i.mp4",
      segments: [{ url: "http://test.invalid/s/a.mp4", durationMs: 3003 }],
    });
  });

  it("refuses a playlist with more segments than the cap, and takes one with exactly the cap", () => {
    const list = (n: number) =>
      `#EXTM3U\n${Array.from({ length: n }, (_v, i) => `#EXTINF:3,\ns${i}.mp4`).join("\n")}\n`;
    expect(() => parsePlaylist(list(MAX_SEGMENTS + 1), BASE)).toThrow(
      FeederError,
    );
    const ok = parsePlaylist(list(MAX_SEGMENTS), BASE);
    expect(ok.kind === "media" && ok.segments.length).toBe(MAX_SEGMENTS);
  });

  it("refuses a reference on another origin, so the headers never go there", () => {
    const text = "#EXTM3U\n#EXTINF:4,\nhttp://elsewhere.invalid/a.ts\n";
    expect(() => parsePlaylist(text, BASE)).toThrow(FeederError);
    const map =
      '#EXTM3U\n#EXT-X-MAP:URI="http://elsewhere.invalid/i.mp4"\n#EXTINF:4,\na.ts\n';
    expect(() => parsePlaylist(map, BASE)).toThrow(FeederError);
  });
});

describe("startSegmentIndex", () => {
  const segs = [4000, 4000, 4000, 2500].map((durationMs, i) => ({
    url: `u${i}`,
    durationMs,
  }));
  it("picks the segment holding the offset", () => {
    expect(startSegmentIndex(segs, 0)).toBe(0);
    expect(startSegmentIndex(segs, 3999)).toBe(0);
    expect(startSegmentIndex(segs, 4000)).toBe(1);
    expect(startSegmentIndex(segs, 9000)).toBe(2);
    expect(startSegmentIndex(segs, 12000)).toBe(3);
  });
  it("clamps: a negative offset to the first, one past the end to the last", () => {
    expect(startSegmentIndex(segs, -5)).toBe(0);
    expect(startSegmentIndex(segs, 999_999)).toBe(3);
  });
});

// A fake network: url -> status and body. Records every request in order.
function fakeNetwork(
  routes: Record<string, { status?: number; body?: string }>,
) {
  const calls: {
    url: string;
    headers: Readonly<Record<string, string>>;
    initSegment?: boolean;
  }[] = [];
  const fetchFn: FeederFetch = (url, init) => {
    calls.push({
      url,
      headers: init.headers,
      initSegment: init.initSegment,
    });
    const route = routes[url];
    const status = route === undefined ? 404 : (route.status ?? 200);
    const body = route?.body ?? "";
    return Promise.resolve({
      ok: status >= 200 && status < 300,
      status,
      text: () => Promise.resolve(body),
      arrayBuffer: () =>
        Promise.resolve(new TextEncoder().encode(body).buffer as ArrayBuffer),
    });
  };
  return { calls, fetchFn };
}

function fakeSink() {
  const appended: string[] = [];
  let ended = 0;
  const sink: FeederSink = {
    append: (data) => {
      appended.push(new TextDecoder().decode(new Uint8Array(data)));
      return Promise.resolve();
    },
    endOfStream: () => {
      ended++;
    },
  };
  return { sink, appended, ended: () => ended };
}

const ROUTES = {
  [BASE]: { body: MASTER },
  "http://test.invalid/s/media.m3u8": { body: MEDIA },
  "http://test.invalid/s/init.mp4": { body: "INIT" },
  "http://test.invalid/s/seg000.m4s": { body: "S0" },
  "http://test.invalid/s/seg001.m4s": { body: "S1" },
  "http://test.invalid/s/seg002.m4s": { body: "S2" },
  "http://test.invalid/s/seg003.m4s": { body: "S3" },
};

const base = {
  playlistUrl: BASE,
  headers: { Authorization: "synthetic" },
  startOffsetMs: 0,
  isCancelled: () => false,
  bufferedAheadMs: () => 0,
  sleep: () => Promise.resolve(),
};

describe("runFeeder", () => {
  it("fetches master, media playlist, init, then segments in order, and ends the stream", async () => {
    const net = fakeNetwork(ROUTES);
    const out = fakeSink();
    const result = await runFeeder({
      ...base,
      fetch: net.fetchFn,
      sink: out.sink,
    });
    expect(result).toBe("ended");
    expect(net.calls.map((c) => c.url.split("/").pop())).toEqual([
      "master.m3u8",
      "media.m3u8",
      "init.mp4",
      "seg000.m4s",
      "seg001.m4s",
      "seg002.m4s",
      "seg003.m4s",
    ]);
    expect(out.appended).toEqual(["INIT", "S0", "S1", "S2", "S3"]);
    // Only the init segment's fetch says so, so that the caller may cap it small.
    expect(
      net.calls
        .filter((c) => c.initSegment === true)
        .map((c) => c.url.split("/").pop()),
    ).toEqual(["init.mp4"]);
    expect(out.ended()).toBe(1);
  });

  it("sends the headers on every request", async () => {
    const net = fakeNetwork(ROUTES);
    await runFeeder({ ...base, fetch: net.fetchFn, sink: fakeSink().sink });
    expect(
      net.calls.every((c) => c.headers.Authorization === "synthetic"),
    ).toBe(true);
  });

  it("starts at the segment holding the offset, init still first, and says where it starts", async () => {
    const net = fakeNetwork(ROUTES);
    const out = fakeSink();
    const started: number[] = [];
    await runFeeder({
      ...base,
      startOffsetMs: 9000,
      fetch: net.fetchFn,
      sink: out.sink,
      onFirstSegment: (segmentStartMs) => started.push(segmentStartMs),
    });
    expect(out.appended).toEqual(["INIT", "S2", "S3"]);
    expect(started).toEqual([8000]);
  });

  it("takes a media playlist given directly", async () => {
    const net = fakeNetwork({
      ...ROUTES,
      [BASE]: { body: MEDIA },
    });
    const out = fakeSink();
    await runFeeder({ ...base, fetch: net.fetchFn, sink: out.sink });
    expect(out.appended).toEqual(["INIT", "S0", "S1", "S2", "S3"]);
  });

  it("ends with a typed error on a missing segment, and asks for nothing after it", async () => {
    const net = fakeNetwork({
      ...ROUTES,
      "http://test.invalid/s/seg001.m4s": { status: 404 },
    });
    const out = fakeSink();
    const error = await runFeeder({
      ...base,
      fetch: net.fetchFn,
      sink: out.sink,
    }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(FeederError);
    expect(error).toMatchObject({ kind: "segment", status: 404 });
    expect((error as Error).message).not.toMatch(/test\.invalid|seg001/);
    expect(net.calls.map((c) => c.url.split("/").pop())).toEqual([
      "master.m3u8",
      "media.m3u8",
      "init.mp4",
      "seg000.m4s",
      "seg001.m4s",
    ]);
    expect(out.appended).toEqual(["INIT", "S0"]);
    expect(out.ended()).toBe(0);
  });

  it("ends with a typed error on a missing playlist or init segment", async () => {
    const noMedia = fakeNetwork({ [BASE]: { body: MASTER } });
    await expect(
      runFeeder({ ...base, fetch: noMedia.fetchFn, sink: fakeSink().sink }),
    ).rejects.toMatchObject({ kind: "playlist", status: 404 });
    const noInit = fakeNetwork({
      ...ROUTES,
      "http://test.invalid/s/init.mp4": { status: 500 },
    });
    await expect(
      runFeeder({ ...base, fetch: noInit.fetchFn, sink: fakeSink().sink }),
    ).rejects.toMatchObject({ kind: "segment", status: 500 });
  });

  it("turns a failed request into a network error that carries nothing the platform said", async () => {
    const failing: FeederFetch = () =>
      Promise.reject(new Error("connect to http://test.invalid failed"));
    const error = await runFeeder({
      ...base,
      fetch: failing,
      sink: fakeSink().sink,
    }).catch((e: unknown) => e);
    expect(error).toMatchObject({ kind: "network", status: null });
    expect((error as Error).message).not.toMatch(/test\.invalid/);
  });

  it("turns a refused append into an append error", async () => {
    const net = fakeNetwork(ROUTES);
    const sink: FeederSink = {
      append: () => Promise.reject(new Error("QuotaExceeded")),
      endOfStream: () => undefined,
    };
    await expect(
      runFeeder({ ...base, fetch: net.fetchFn, sink }),
    ).rejects.toMatchObject({
      kind: "append",
    });
  });

  it("makes no request at all when already cancelled", async () => {
    const net = fakeNetwork(ROUTES);
    const out = fakeSink();
    const result = await runFeeder({
      ...base,
      isCancelled: () => true,
      fetch: net.fetchFn,
      sink: out.sink,
    });
    expect(result).toBe("cancelled");
    expect(net.calls).toEqual([]);
    expect(out.ended()).toBe(0);
  });

  it("stops on cancel between segments: no later request, no end of stream", async () => {
    const net = fakeNetwork(ROUTES);
    let cancelled = false;
    const appended: string[] = [];
    const sink: FeederSink = {
      append: (data) => {
        appended.push(new TextDecoder().decode(new Uint8Array(data)));
        if (appended.length === 2) cancelled = true; // after the first segment
        return Promise.resolve();
      },
      endOfStream: jest.fn(),
    };
    const result = await runFeeder({
      ...base,
      isCancelled: () => cancelled,
      fetch: net.fetchFn,
      sink,
    });
    expect(result).toBe("cancelled");
    expect(appended).toEqual(["INIT", "S0"]);
    expect(net.calls.map((c) => c.url.split("/").pop())).toEqual([
      "master.m3u8",
      "media.m3u8",
      "init.mp4",
      "seg000.m4s",
    ]);
    expect(sink.endOfStream).not.toHaveBeenCalled();
  });

  it("drops a segment that arrives after cancel instead of appending it", async () => {
    let cancelled = false;
    const net = fakeNetwork(ROUTES);
    const slow: FeederFetch = async (url, init) => {
      const response = await net.fetchFn(url, init);
      if (url.endsWith("seg000.m4s")) cancelled = true; // cancelled while this one was in flight
      return response;
    };
    const out = fakeSink();
    const result = await runFeeder({
      ...base,
      isCancelled: () => cancelled,
      fetch: slow,
      sink: out.sink,
    });
    expect(result).toBe("cancelled");
    expect(out.appended).toEqual(["INIT"]);
  });

  it("waits while the player has enough buffered, and stops waiting on cancel", async () => {
    const net = fakeNetwork(ROUTES);
    const out = fakeSink();
    let ahead = 20_000;
    const sleeps: number[] = [];
    const result = await runFeeder({
      ...base,
      fetch: net.fetchFn,
      sink: out.sink,
      bufferedAheadMs: () => ahead,
      sleep: (ms) => {
        sleeps.push(ms);
        if (sleeps.length === 3) ahead = 0;
        return Promise.resolve();
      },
    });
    expect(result).toBe("ended");
    expect(sleeps).toHaveLength(3);

    const net2 = fakeNetwork(ROUTES);
    let stop = false;
    const waited = await runFeeder({
      ...base,
      isCancelled: () => stop,
      fetch: net2.fetchFn,
      sink: fakeSink().sink,
      bufferedAheadMs: () => 99_000,
      sleep: () => {
        stop = true;
        return Promise.resolve();
      },
    });
    expect(waited).toBe("cancelled");
    expect(net2.calls.map((c) => c.url.split("/").pop())).toEqual([
      "master.m3u8",
      "media.m3u8",
      "init.mp4",
    ]);
  });
});
