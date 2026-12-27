// Tests for the Shaka scheme plugin. Fakes only: Shaka itself is never imported (Jest cannot load it). The app's fetch
// is a fake that records its calls, the abortable operation is a plain object, and the error carries its failure so a
// test can read it.

import type { StreamFetch, StreamResponse } from "../streamFetch";
import type {
  ShakaFailure,
  ShakaRequestLike,
  ShakaSchemePlugin,
} from "./shakaFetch";
import { MAX_PLAYLIST_BYTES } from "../streamFetch";
import {
  MAX_PLAYLIST_LINES,
  MAX_SEGMENTS,
  MAX_DISCONTINUITIES,
  MAX_LINE,
  MAX_MAP_TAGS,
  MAX_REQUEST_URI,
  MAX_TAG_WORK,
  MAX_VARIANT_TAGS,
  MANIFEST_REQUEST,
  SEGMENT_REQUEST,
  httpOrigin,
  makeShakaFetch,
  checkedLines,
} from "./shakaFetch";

/** The playlist Shaka is loading; requests may only go to its origin. */
const PLAYLIST = "https://a.example:8096/x?y";

/** The one segment used in most tests. */
const URI = "https://a.example:8096/seg.ts";

/** The headers the app's fetch adds (a token lives in the client, not here). */
const HEADERS: Readonly<Record<string, string>> = Object.freeze({
  Authorization: "Bearer test-token",
});

const DATA = new ArrayBuffer(4);

const REQUEST: ShakaRequestLike = { uris: [URI] };

/** An error carrying the failure the plugin built, so a test can read it. */
interface FailureError extends Error {
  readonly failure: ShakaFailure;
}

/** Resolves with the error a call rejected with; fails the test when the call resolved instead. */
async function rejected(promise: Promise<unknown>): Promise<FailureError> {
  try {
    await promise;
  } catch (error) {
    return error as FailureError;
  }
  throw new Error("the call was expected to be rejected");
}

/** A 2xx answer carrying `data`. */
function okResponse(data: ArrayBuffer, status = 200): StreamResponse {
  return {
    ok: true,
    status,
    arrayBuffer: () => Promise.resolve(data),
  };
}

/** A 2xx answer whose body cannot be read (the connection dropped). Its text names the playlist, as a real one might. */
function unreadableResponse(): StreamResponse {
  return {
    ok: true,
    status: 200,
    arrayBuffer: () => Promise.reject(new Error(`lost ${PLAYLIST}`)),
  };
}

/** An answer that is not 2xx. Reading its body is a mistake, so it throws the test. */
function failureResponse(status: number): StreamResponse {
  return {
    ok: false,
    status,
    arrayBuffer: () => {
      throw new Error("the body of a failed answer must not be read");
    },
  };
}

/** A promise a test settles by hand, so it can hold an answer back. */
interface Deferred<T> {
  readonly promise: Promise<T>;
  resolve(value: T): void;
  reject(reason: unknown): void;
}

function deferred<T>(): Deferred<T> {
  let resolve: (value: T) => void = () => {};
  let reject: (reason: unknown) => void = () => {};
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** One call the plugin made to the app's fetch. */
interface FetchCall {
  readonly url: string;
  readonly init: Parameters<StreamFetch>[1];
}

interface Harness {
  /** The plugin under test, as Shaka would call it. */
  readonly plugin: ShakaSchemePlugin;
  /** The plugin as made, with no default request type. */
  readonly rawPlugin: ShakaSchemePlugin;
  /** Every call the plugin made to the app's fetch, in order. */
  readonly calls: FetchCall[];
  /** How many times a body was read. */
  readonly bodyReads: () => number;
}

/**
 * A plugin wired to fakes: the app's fetch answers with `answer` (recording the calls and counting body reads), the
 * abortable operation is a plain object, and the error carries its failure.
 */
function harness(
  playlistUrl: string,
  answer: (url: string) => Promise<StreamResponse>,
  subtitleUrl?: string,
): Harness {
  const calls: FetchCall[] = [];
  let bodyReads = 0;

  const fetchFn: StreamFetch = (url, init) => {
    calls.push({ url, init });
    return answer(url).then((response) => ({
      ok: response.ok,
      status: response.status,
      arrayBuffer: () => {
        bodyReads++;
        return response.arrayBuffer();
      },
    }));
  };

  const plugin = makeShakaFetch({
    fetch: fetchFn,
    headers: HEADERS,
    playlistUrl,
    subtitleUrl,
    operation: (promise, onAbort) => ({ promise, abort: onAbort }),
    error: (failure) => Object.assign(new Error("fixed"), { failure }),
  });

  // Shaka always passes a request type; most tests are about a segment.
  return {
    plugin: (uri, request, requestType = SEGMENT_REQUEST) =>
      plugin(uri, request, requestType),
    rawPlugin: plugin,
    calls,
    bodyReads: () => bodyReads,
  };
}

const playlistWithinLimits = (data: ArrayBuffer): boolean =>
  checkedLines(data) !== null;

describe("httpOrigin", () => {
  it("reads the origin of an absolute http(s) url, lower-cased", () => {
    expect(httpOrigin("https://a.example:8096/x?y")).toBe(
      "https://a.example:8096",
    );
    expect(httpOrigin("HTTP://A.Example/p")).toBe("http://a.example");
    expect(httpOrigin("https://a.example")).toBe("https://a.example");
  });

  it("answers null for anything that is not an absolute http(s) url", () => {
    expect(httpOrigin("/relative")).toBeNull();
    expect(httpOrigin("blob:abc")).toBeNull();
    expect(httpOrigin("data:x")).toBeNull();
    expect(httpOrigin("ftp://a.example/x")).toBeNull();
    expect(httpOrigin("")).toBeNull();
  });
});

describe("makeShakaFetch", () => {
  it("marks a segment request for exactly the tune's subtitle URL as the subtitle, so the fetch caps it (#88)", async () => {
    const subtitle = `${URI}.vtt`;
    const h = harness(
      PLAYLIST,
      () => Promise.resolve(okResponse(DATA)),
      subtitle,
    );
    await h.plugin(subtitle, REQUEST).promise;
    await h.plugin(URI, REQUEST).promise;
    await h.plugin(subtitle, REQUEST, MANIFEST_REQUEST).promise;
    expect(h.calls.map((c) => [c.init.playlist, c.init.subtitle])).toEqual([
      [false, true],
      [false, false],
      [true, false],
    ]);
  });

  it("caps a subtitle path even when the URI differs from the tune's subtitle URL, failing closed", async () => {
    const h = harness(
      PLAYLIST,
      () => Promise.resolve(okResponse(DATA)),
      `${URI}.vtt`,
    );
    const base = new URL(URI).origin;
    await h.plugin(`${base}/Videos/x/s/Subtitles/3/0/STREAM.VTT`, REQUEST)
      .promise;
    await h.plugin(`${base}/Videos/x/s/Subtitles/3/0/Stream%2Evtt?x=1`, REQUEST)
      .promise;
    await h.plugin(`${base}/Videos/x/hls1/main/0.mp4`, REQUEST).promise;
    expect(h.calls.map((c) => c.init.subtitle)).toEqual([true, true, false]);
  });

  it("fetches a same-origin uri through the app's fetch and answers Shaka's shape", async () => {
    const h = harness(PLAYLIST, () => Promise.resolve(okResponse(DATA)));

    const response = await h.plugin(URI, REQUEST).promise;

    expect(h.calls).toHaveLength(1);
    expect(h.calls[0].url).toBe(URI);
    expect(h.calls[0].init.headers).toBe(HEADERS);
    // Only the app's headers, and whether it is a playlist (a segment here): nothing of Shaka's request.
    expect(h.calls[0].init).toEqual({
      signal: expect.any(AbortSignal),
      headers: HEADERS,
      playlist: false,
      subtitle: false,
    });
    expect(h.bodyReads()).toBe(1);

    expect(response.uri).toBe(URI);
    expect(response.originalUri).toBe(URI);
    expect(response.data).toBe(DATA);
    expect(response.status).toBe(200);
    expect(response.headers).toEqual({});
    expect(response.fromCache).toBe(false);
    expect(response.originalRequest).toBe(REQUEST);
  });

  const otherOrigins = [
    "https://b.example:8096/seg.ts", // another host
    "https://a.example:9000/seg.ts", // another port
    "http://a.example:8096/seg.ts", // another scheme
  ];

  it.each(otherOrigins)("refuses %s before fetching", async (uri) => {
    const h = harness(PLAYLIST, () => Promise.resolve(okResponse(DATA)));

    const error = await rejected(h.plugin(uri, { uris: [uri] }).promise);

    expect(error.failure).toEqual({ kind: "refused" });
    expect(h.calls).toHaveLength(0);
  });

  it("refuses every call when the playlist url is not http(s)", async () => {
    const h = harness("blob:abc", () => Promise.resolve(okResponse(DATA)));

    const error = await rejected(h.plugin(URI, REQUEST).promise);

    expect(error.failure).toEqual({ kind: "refused" });
    expect(h.calls).toHaveLength(0);
  });

  it("refuses a relative uri", async () => {
    const h = harness(PLAYLIST, () => Promise.resolve(okResponse(DATA)));

    const error = await rejected(
      h.plugin("/seg.ts", { uris: ["/seg.ts"] }).promise,
    );

    expect(error.failure).toEqual({ kind: "refused" });
    expect(h.calls).toHaveLength(0);
  });

  it("reports a failed fetch without repeating what the platform said", async () => {
    const h = harness(PLAYLIST, () =>
      Promise.reject(new Error(`could not reach ${URI}`)),
    );

    const error = await rejected(h.plugin(URI, REQUEST).promise);

    expect(error.failure).toEqual({ kind: "network" });
    expect(error.message).not.toContain("a.example");
  });

  it("reports a fetch that throws before it answers with a promise", async () => {
    const h = harness(PLAYLIST, () => {
      throw new Error(`could not reach ${URI}`);
    });

    const error = await rejected(h.plugin(URI, REQUEST).promise);

    expect(error.failure).toEqual({ kind: "network" });
    expect(error.message).not.toContain("a.example");
  });

  it("reports a status when the answer is not 2xx, without reading the body", async () => {
    const h = harness(PLAYLIST, () => Promise.resolve(failureResponse(404)));

    const error = await rejected(h.plugin(URI, REQUEST).promise);

    expect(error.failure).toEqual({ kind: "status", status: 404 });
    expect(h.bodyReads()).toBe(0);
  });

  it("reports a network failure when the body cannot be read", async () => {
    const h = harness(PLAYLIST, () => Promise.resolve(unreadableResponse()));

    const error = await rejected(h.plugin(URI, REQUEST).promise);

    expect(error.failure).toEqual({ kind: "network" });
    expect(error.message).not.toContain("a.example");
    expect(h.bodyReads()).toBe(1);
  });

  it("drops a call that was aborted while the fetch was out", async () => {
    const answer = deferred<StreamResponse>();
    const h = harness(PLAYLIST, () => answer.promise);

    const operation = h.plugin(URI, REQUEST);
    const settled = rejected(operation.promise);

    await operation.abort();
    answer.resolve(okResponse(DATA));

    expect((await settled).failure).toEqual({ kind: "aborted" });
    // The answer came back, but it was never read.
    expect(h.bodyReads()).toBe(0);
    expect(h.calls).toHaveLength(1);
  });

  it("settles an aborted call at once, though the fetch never answers (#484)", async () => {
    const h = harness(PLAYLIST, () => deferred<StreamResponse>().promise);

    const operation = h.plugin(URI, REQUEST);
    const settled = rejected(operation.promise);
    await operation.abort();

    expect((await settled).failure).toEqual({ kind: "aborted" });
  });

  it("cuts the request itself when the call is aborted (#484)", async () => {
    const h = harness(PLAYLIST, () => deferred<StreamResponse>().promise);

    const operation = h.plugin(URI, REQUEST);
    const signal = h.calls[0].init.signal;
    expect(signal?.aborted).toBe(false);
    void rejected(operation.promise);
    await operation.abort();

    expect(signal?.aborted).toBe(true);
  });

  it("calls a fetch that fails after an abort aborted, not a network failure", async () => {
    const answer = deferred<StreamResponse>();
    const h = harness(PLAYLIST, () => answer.promise);

    const operation = h.plugin(URI, REQUEST);
    const settled = rejected(operation.promise);

    await operation.abort();
    answer.reject(new Error("cancelled"));

    expect((await settled).failure).toEqual({ kind: "aborted" });
  });

  it("refuses a uri that only starts like the playlist's origin", async () => {
    const tricky = "https://a.example:8096@b.example/seg.ts";
    const h = harness(PLAYLIST, () => Promise.resolve(okResponse(DATA)));

    const error = await rejected(h.plugin(tricky, { uris: [tricky] }).promise);

    expect(error.failure).toEqual({ kind: "refused" });
    expect(h.calls).toHaveLength(0);
  });

  it("keeps each call's abort to itself", async () => {
    const first = deferred<StreamResponse>();
    const second = deferred<StreamResponse>();
    const h = harness(PLAYLIST, (url) =>
      url.endsWith("one.ts") ? first.promise : second.promise,
    );

    const one = h.plugin("https://a.example:8096/one.ts", { uris: [] });
    const two = h.plugin("https://a.example:8096/two.ts", { uris: [] });
    const settledOne = rejected(one.promise);
    const settledTwo = two.promise;

    await one.abort();
    first.resolve(okResponse(DATA));
    second.resolve(okResponse(DATA, 206));

    expect((await settledOne).failure).toEqual({ kind: "aborted" });
    expect((await settledTwo).status).toBe(206);
    expect(h.bodyReads()).toBe(1);
  });

  it("sends the configured headers and never Shaka's", async () => {
    const h = harness(PLAYLIST, () => Promise.resolve(okResponse(DATA)));
    const request = {
      uris: [URI],
      headers: { "X-From-Shaka": "never" },
    } as unknown as ShakaRequestLike;

    await h.plugin(URI, request).promise;

    expect(h.calls).toHaveLength(1);
    expect(h.calls[0].init.headers).toBe(HEADERS);
    // Only the app's headers, and whether it is a playlist (a segment here): nothing of Shaka's request.
    expect(h.calls[0].init).toEqual({
      signal: expect.any(AbortSignal),
      headers: HEADERS,
      playlist: false,
      subtitle: false,
    });
  });
});

describe("a playlist's answer", () => {
  it("is handed to Shaka a turn after the check, so queued work runs between the two", async () => {
    const list = "#EXTM3U\n#EXTINF:4,\na.mp4\n#EXT-X-ENDLIST";
    const order: string[] = [];
    const h = harness(URI, () => {
      setTimeout(() => order.push("key"), 0);
      return Promise.resolve(
        okResponse(new TextEncoder().encode(list).buffer as ArrayBuffer),
      );
    });
    await h.plugin(URI, REQUEST, MANIFEST_REQUEST).promise;
    order.push("parse");
    expect(order).toEqual(["key", "parse"]);
  });
});

describe("a playlist aborted during that turn", () => {
  it("ends as aborted", async () => {
    let abort: () => void = () => {};
    const h = harness(URI, () => {
      setTimeout(() => abort(), 0);
      return Promise.resolve(
        okResponse(new TextEncoder().encode("#EXTM3U\n").buffer as ArrayBuffer),
      );
    });
    const call = h.plugin(URI, REQUEST, MANIFEST_REQUEST);
    abort = () => void call.abort();
    expect((await rejected(call.promise)).failure.kind).toBe("aborted");
  });
});

describe("the playlist limits", () => {
  const bytes = (text: string): ArrayBuffer =>
    new TextEncoder().encode(text).buffer as ArrayBuffer;
  const list = (n: number, duration = "4.0"): string =>
    "#EXTM3U\n" +
    Array.from(
      { length: n },
      (_, i) => `#EXTINF:${duration},\nseg${i}.mp4`,
    ).join("\n") +
    "\n#EXT-X-ENDLIST";

  it("accepts a playlist within them", () => {
    expect(playlistWithinLimits(bytes(list(3)))).toBe(true);
    expect(playlistWithinLimits(bytes(list(MAX_SEGMENTS)))).toBe(true);
    expect(playlistWithinLimits(bytes(list(1, "60.000000")))).toBe(true);
    expect(playlistWithinLimits(bytes(list(1, "0")))).toBe(true);
  });

  it("refuses too many segments, too many lines, or a duration that is not 0 to 60 s", () => {
    expect(playlistWithinLimits(bytes(list(MAX_SEGMENTS + 1)))).toBe(false);
    expect(playlistWithinLimits(bytes("\n".repeat(MAX_PLAYLIST_LINES)))).toBe(
      false,
    );
    for (const duration of ["60.001", "-1", "NaN", "abc", "1e9", "Infinity"]) {
      expect(playlistWithinLimits(bytes(list(1, duration)))).toBe(false);
    }
  });

  it("counts lines as Shaka does: CR-only and mixed line endings are no way around the limits", () => {
    const cr = (n: number, duration = "4.0"): string =>
      "#EXTM3U\r" +
      Array.from(
        { length: n },
        (_, i) => `#EXTINF:${duration},\rseg${i}.mp4`,
      ).join("\r") +
      "\r#EXT-X-ENDLIST";
    expect(playlistWithinLimits(bytes(cr(3)))).toBe(true);
    expect(playlistWithinLimits(bytes(cr(MAX_SEGMENTS + 1)))).toBe(false);
    expect(playlistWithinLimits(bytes("\r".repeat(MAX_PLAYLIST_LINES)))).toBe(
      false,
    );
    // Only the first entry ends in "\n"; the bad duration is in a CR-only line (and the same with a good one passes).
    expect(
      playlistWithinLimits(
        bytes(
          "#EXTM3U\n#EXTINF:4,\na.mp4\r#EXTINF:999,\rb.mp4\r#EXT-X-ENDLIST",
        ),
      ),
    ).toBe(false);
    expect(
      playlistWithinLimits(
        bytes("#EXTM3U\n#EXTINF:4,\na.mp4\r#EXTINF:9,\rb.mp4\r#EXT-X-ENDLIST"),
      ),
    ).toBe(true);
    // "\r\n" is one line break, not two.
    const crlf = "\r\n".repeat(MAX_PLAYLIST_LINES - 2);
    expect(playlistWithinLimits(bytes(crlf))).toBe(true);
  });

  it("refuses anything but ASCII, an invalid byte included, and reads past a byte order mark", () => {
    const list = "#EXTM3U\n#EXTINF:4,\na.mp4\n#EXT-X-ENDLIST";
    const raw = (...extra: number[]): ArrayBuffer =>
      new Uint8Array([...new Uint8Array(bytes(`${list}\n`)), ...extra]).buffer;
    expect(playlistWithinLimits(raw())).toBe(true);
    // "é" in UTF-8, a lone byte that decodes to U+FFFD, and U+FFFD itself.
    expect(playlistWithinLimits(raw(0xc3, 0xa9))).toBe(false);
    expect(playlistWithinLimits(raw(0xff))).toBe(false);
    expect(playlistWithinLimits(raw(0xef, 0xbf, 0xbd))).toBe(false);
    const marked = new Uint8Array([0xef, 0xbb, 0xbf, ...new Uint8Array(raw())]);
    expect(playlistWithinLimits(marked.buffer)).toBe(true);
  });

  it("refuses any variable definition, which Shaka would expand", () => {
    const refs = "{$v}".repeat(1000);
    expect(
      playlistWithinLimits(
        bytes(
          `#EXTM3U\n#EXT-X-DEFINE:NAME="v",VALUE="xxxx"\n#EXTINF:4,\n${refs}.mp4`,
        ),
      ),
    ).toBe(false);
    expect(
      playlistWithinLimits(bytes('#EXTM3U\n#EXT-X-DEFINE:IMPORT="v"\n')),
    ).toBe(false);
    // Shaka matches tags case-sensitively: a lower-case line is a comment to it, and so is accepted here.
    expect(
      playlistWithinLimits(
        bytes('#EXTM3U\n#ext-x-define:NAME="v",VALUE="x"\n'),
      ),
    ).toBe(true);
  });

  it("bounds each variant tag Shaka multiplies", () => {
    const master = (tag: string, n: number): string =>
      "#EXTM3U\n" +
      Array.from(
        { length: n },
        (_, i) => `${tag}:BANDWIDTH=1\nv${i}.m3u8`,
      ).join("\n");
    for (const tag of [
      "#EXT-X-STREAM-INF",
      "#EXT-X-I-FRAME-STREAM-INF",
      "#EXT-X-IMAGE-STREAM-INF",
    ]) {
      expect(playlistWithinLimits(bytes(master(tag, MAX_VARIANT_TAGS)))).toBe(
        true,
      );
      expect(
        playlistWithinLimits(bytes(master(tag, MAX_VARIANT_TAGS + 1))),
      ).toBe(false);
    }
  });

  it("refuses any rendition: the app burns subtitles in, so Jellyfin sends none", () => {
    for (const attributes of [
      'TYPE=SUBTITLES,GROUP-ID="s",NAME="en",URI="s.m3u8"',
      'TYPE=AUDIO,GROUP-ID="a",URI="a.m3u8",TYPE=SUBTITLES',
      'TYPE=AUDIO,GROUP-ID="a",NAME="x,TYPE=SUBTITLES,y",URI="a.m3u8"',
      'GROUP-ID="s", TYPE=AUDIO',
    ]) {
      expect(
        playlistWithinLimits(bytes(`#EXTM3U\n#EXT-X-MEDIA:${attributes}\n`)),
      ).toBe(false);
    }
    // The bare tag; and one only Shaka-style CR splitting exposes as a tag line.
    expect(playlistWithinLimits(bytes("#EXTM3U\n#EXT-X-MEDIA\n"))).toBe(false);
    expect(playlistWithinLimits(bytes("#EXTM3U\r#EXT-X-MEDIA\r"))).toBe(false);
  });

  it("allows each header tag once", () => {
    for (const tag of [
      "#EXTM3U",
      "#EXT-X-VERSION:7",
      "#EXT-X-INDEPENDENT-SEGMENTS",
      "#EXT-X-TARGETDURATION:6",
      "#EXT-X-MEDIA-SEQUENCE:0",
      "#EXT-X-PLAYLIST-TYPE:VOD",
      "#EXT-X-DISCONTINUITY-SEQUENCE:0",
      "#EXT-X-ENDLIST",
    ]) {
      const base = "#EXTM3U\n#EXTINF:4,\na.mp4\n#EXT-X-ENDLIST";
      const twice =
        tag === "#EXTM3U" || tag === "#EXT-X-ENDLIST"
          ? `${base}\n${tag}`
          : `${base}\n${tag}\n${tag}`;
      expect(playlistWithinLimits(bytes(twice))).toBe(false);
      // And once is allowed: the refusal above is the once-only rule, not the tag being unknown.
      const once =
        tag === "#EXTM3U" || tag === "#EXT-X-ENDLIST"
          ? base
          : `#EXTM3U\n${tag}\n#EXTINF:4,\na.mp4\n#EXT-X-ENDLIST`;
      expect(playlistWithinLimits(bytes(once))).toBe(true);
    }
  });

  it("allows at most one segment shorter than half a second", () => {
    const list2 = (a: string, b: string): string =>
      `#EXTM3U\n#EXTINF:${a},\na.mp4\n#EXTINF:${b},\nb.mp4\n#EXT-X-ENDLIST`;
    expect(playlistWithinLimits(bytes(list2("6", "0.2")))).toBe(true);
    expect(playlistWithinLimits(bytes(list2("0.2", "0.2")))).toBe(false);
    expect(playlistWithinLimits(bytes(list2("0.000001", "0.000001")))).toBe(
      false,
    );
  });

  it("reads a duration exactly as Shaka does", () => {
    // Shaka reads "5 9" (up to the first comma) as NaN.
    const one = (extinf: string): boolean =>
      playlistWithinLimits(bytes(`#EXTM3U\n${extinf}\na.mp4\n#EXT-X-ENDLIST`));
    expect(one("#EXTINF:5,")).toBe(true);
    expect(one("#EXTINF:5 9,")).toBe(false);
    expect(one("#EXTINF")).toBe(false);
    // Shaka's regex matches neither an empty value nor one with "=": it would throw, so both are refused.
    expect(
      playlistWithinLimits(bytes("#EXTM3U\n#EXTINF:\na.mp4\n#EXT-X-ENDLIST")),
    ).toBe(false);
    expect(
      playlistWithinLimits(
        bytes("#EXTM3U\n#EXTINF:4=x\na.mp4\n#EXT-X-ENDLIST"),
      ),
    ).toBe(false);
    expect(
      playlistWithinLimits(
        bytes("#EXTM3U\n#EXTINF:6.000000, nodesc\na.mp4\n#EXT-X-ENDLIST"),
      ),
    ).toBe(true);
  });

  it("accepts Jellyfin's master and media playlist shapes", () => {
    const master =
      "#EXTM3U\n" +
      '#EXT-X-STREAM-INF:BANDWIDTH=4000000,AVERAGE-BANDWIDTH=4000000,VIDEO-RANGE=SDR,CODECS="avc1.640029,mp4a.40.2",RESOLUTION=1920x1080,FRAME-RATE=23.976\n' +
      "main.m3u8?DeviceId=d&MediaSourceId=s\n" +
      // Jellyfin's trickplay entry (Shaka is set not to fetch it).
      '#EXT-X-IMAGE-STREAM-INF:BANDWIDTH=12000,RESOLUTION=320x180,CODECS="jpeg",URI="Trickplay/320/tiles.m3u8?MediaSourceId=s"\n';
    const media =
      "#EXTM3U\n#EXT-X-PLAYLIST-TYPE:VOD\n#EXT-X-VERSION:7\n#EXT-X-TARGETDURATION:6\n#EXT-X-MEDIA-SEQUENCE:0\n" +
      '#EXT-X-MAP:URI="hls1/main/-1.mp4?x=1"\n' +
      "#EXTINF:6.0000, nodesc\nhls1/main/0.mp4?x=1\n#EXTINF:6.0000, nodesc\nhls1/main/1.mp4?x=1\n#EXT-X-ENDLIST\n";
    expect(playlistWithinLimits(bytes(master))).toBe(true);
    expect(playlistWithinLimits(bytes(media))).toBe(true);
  });

  it("refuses every tag outside the allowed ones", () => {
    for (const line of [
      '#EXT-X-KEY:METHOD=AES-128,URI="k"',
      '#EXT-X-SESSION-KEY:METHOD=AES-128,URI="k0"',
      '#EXT-X-DATERANGE:ID="a",START-DATE="2026-01-01T00:00:00Z",END-ON-NEXT=YES',
      '#EXT-X-CONTENT-STEERING:SERVER-URI="s.json"',
      "#EXT-X-PROGRAM-DATE-TIME:2026-01-01T00:00:00Z",
      '#EXT-X-PART:DURATION=1,URI="p.mp4"',
      "#EXT-X-SKIP:SKIPPED-SEGMENTS=1",
      '#EXT-X-SESSION-DATA:DATA-ID="a",VALUE="b"',
      "#EXT-X-SOMETHING-NEW",
    ]) {
      expect(
        playlistWithinLimits(bytes(`#EXTM3U\n${line}\n#EXT-X-ENDLIST`)),
      ).toBe(false);
    }
    // A comment (no "EXT") is ignored, as Shaka ignores it.
    expect(playlistWithinLimits(bytes("#EXTM3U\n# a comment\n"))).toBe(true);
  });

  it("plays on-demand playlists only: segments need an end, and no EVENT type", () => {
    const open = "#EXTM3U\n#EXTINF:4,\na.mp4\n";
    expect(playlistWithinLimits(bytes(open))).toBe(false);
    expect(playlistWithinLimits(bytes(`${open}#EXT-X-ENDLIST\n`))).toBe(true);
    expect(
      playlistWithinLimits(
        bytes(
          `#EXTM3U\n#EXT-X-PLAYLIST-TYPE:EVENT\n${open.slice(8)}#EXT-X-ENDLIST`,
        ),
      ),
    ).toBe(false);
  });

  it("bounds every line's length, URI lines too, and the playlist's size", () => {
    const uri = (n: number): string => "v".repeat(n - ".m3u8".length) + ".m3u8";
    const master = (n: number): string =>
      `#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\n${uri(n)}\n`;
    expect(playlistWithinLimits(bytes(master(MAX_LINE)))).toBe(true);
    expect(playlistWithinLimits(bytes(master(MAX_LINE + 1)))).toBe(false);
    // A comment line too.
    expect(
      playlistWithinLimits(bytes(`#EXTM3U\n#${"c".repeat(MAX_LINE)}\n`)),
    ).toBe(false);
    // Over 8 MiB is refused, even when every line is fine: comment lines just under MAX_LINE.
    const comments = (count: number): string =>
      "#EXTM3U\n" + `#${"c".repeat(MAX_LINE - 2)}\n`.repeat(count);
    const fits = Math.floor(MAX_PLAYLIST_BYTES / MAX_LINE) - 1;
    expect(playlistWithinLimits(bytes(comments(fits)))).toBe(true);
    expect(playlistWithinLimits(bytes(comments(fits + 3)))).toBe(false);
  });

  it("bounds tag line length and the parsing work all tag lines cost", () => {
    const tag = (n: number): string =>
      "#EXT-X-VERSION:" + "7".repeat(n - "#EXT-X-VERSION:".length);
    expect(playlistWithinLimits(bytes(`#EXTM3U\n${tag(MAX_LINE)}`))).toBe(true);
    expect(playlistWithinLimits(bytes(`#EXTM3U\n${tag(MAX_LINE + 1)}`))).toBe(
      false,
    );
    // Lines each within the length cap, together past the work budget.
    const count = Math.ceil(MAX_TAG_WORK / (MAX_LINE * MAX_LINE)) + 1;
    const many = Array.from({ length: count }, () => tag(MAX_LINE)).join("\n");
    expect(playlistWithinLimits(bytes(`#EXTM3U\n${many}`))).toBe(false);
  });

  it("pins the line limit exactly", () => {
    expect(
      playlistWithinLimits(bytes("\n".repeat(MAX_PLAYLIST_LINES - 1))),
    ).toBe(true);
    expect(playlistWithinLimits(bytes("\n".repeat(MAX_PLAYLIST_LINES)))).toBe(
      false,
    );
  });

  it("refuses a manifest answer past the limits, but leaves segments alone", async () => {
    const big = bytes(list(MAX_SEGMENTS + 1));
    const h = harness(PLAYLIST, () => Promise.resolve(okResponse(big)));
    const manifest = await rejected(h.plugin(URI, REQUEST, 0).promise);
    expect(manifest.failure).toEqual({ kind: "refused" });
    const segment = await h.plugin(URI, REQUEST, 1).promise;
    expect(segment.data).toBe(big);
  });

  it("refuses a request for a byte range before fetching", async () => {
    const h = harness(PLAYLIST, () => Promise.resolve(okResponse(DATA)));
    for (const name of ["Range", "range"]) {
      const error = await rejected(
        h.plugin(URI, { uris: [URI], headers: { [name]: "bytes=0-99" } })
          .promise,
      );
      expect(error.failure).toEqual({ kind: "refused" });
    }
    expect(h.calls).toHaveLength(0);
  });

  it("refuses any request that is not for a playlist or a segment, before fetching", async () => {
    const h = harness(PLAYLIST, () => Promise.resolve(okResponse(DATA)));
    for (const type of [2, 3, 4, 5, 6, 7, 8, 9, undefined]) {
      const error = await rejected(h.rawPlugin(URI, REQUEST, type).promise);
      expect(error.failure).toEqual({ kind: "refused" });
    }
    expect(h.calls).toHaveLength(0);
  });

  it("refuses a request URI longer than MAX_REQUEST_URI, before fetching", async () => {
    const h = harness(PLAYLIST, () => Promise.resolve(okResponse(DATA)));
    const long = `https://a.example:8096/${"p".repeat(MAX_REQUEST_URI)}`;
    const error = await rejected(h.plugin(long, { uris: [long] }).promise);
    expect(error.failure).toEqual({ kind: "refused" });
    expect(h.calls).toHaveLength(0);
    const fits = URI + "?" + "q".repeat(MAX_REQUEST_URI - URI.length - 1);
    await expect(
      h.plugin(fits, { uris: [fits] }).promise,
    ).resolves.toBeDefined();
  });

  it("answers a HEAD request empty, without fetching", async () => {
    const h = harness(PLAYLIST, () => Promise.resolve(okResponse(DATA)));
    const answer = await h.plugin(URI, { uris: [URI], method: "HEAD" }).promise;
    expect(answer.data.byteLength).toBe(0);
    expect(h.calls).toHaveLength(0);
  });

  it("marks a playlist request as one, so the fetch caps it small", async () => {
    const h = harness(PLAYLIST, () =>
      Promise.resolve(
        okResponse(new TextEncoder().encode("#EXTM3U\n").buffer as ArrayBuffer),
      ),
    );
    await h.plugin(URI, REQUEST, MANIFEST_REQUEST).promise;
    expect(h.calls[0].init).toEqual({
      signal: expect.any(AbortSignal),
      headers: HEADERS,
      playlist: true,
      subtitle: false,
    });
  });

  it("refuses a playlist that is not plain ASCII", () => {
    const ok = "#EXTM3U\n#EXTINF:4,\na.mp4\n#EXT-X-ENDLIST";
    expect(
      playlistWithinLimits(new TextEncoder().encode(ok).buffer as ArrayBuffer),
    ).toBe(true);
    const euro = "#EXTM3U\n#EXTINF:4,\n\u20ac.mp4\n#EXT-X-ENDLIST";
    expect(
      playlistWithinLimits(
        new TextEncoder().encode(euro).buffer as ArrayBuffer,
      ),
    ).toBe(false);
  });

  it("bounds maps and discontinuities, and refuses a value on a tag that takes none", () => {
    const enc = (t: string): ArrayBuffer =>
      new TextEncoder().encode(t).buffer as ArrayBuffer;
    const maps = (n: number): string =>
      "#EXTM3U\n" +
      Array.from(
        { length: n },
        (_, i) => `#EXT-X-MAP:URI="m${i}.mp4"\n#EXTINF:4,\ns${i}.mp4`,
      ).join("\n") +
      "\n#EXT-X-ENDLIST";
    expect(playlistWithinLimits(enc(maps(MAX_MAP_TAGS)))).toBe(true);
    expect(playlistWithinLimits(enc(maps(MAX_MAP_TAGS + 1)))).toBe(false);
    const breaks = (n: number): string =>
      "#EXTM3U\n" +
      Array.from(
        { length: n },
        (_, i) => `#EXT-X-DISCONTINUITY\n#EXTINF:4,\ns${i}.mp4`,
      ).join("\n") +
      "\n#EXT-X-ENDLIST";
    expect(playlistWithinLimits(enc(breaks(MAX_DISCONTINUITIES)))).toBe(true);
    expect(playlistWithinLimits(enc(breaks(MAX_DISCONTINUITIES + 1)))).toBe(
      false,
    );
    for (const line of [
      "#EXT-X-DISCONTINUITY:a=b",
      "#EXT-X-INDEPENDENT-SEGMENTS:a=b",
      "#EXTM3U:a=b",
    ]) {
      expect(
        playlistWithinLimits(
          enc(`#EXTM3U\n${line}\n#EXTINF:4,\na.mp4\n#EXT-X-ENDLIST`),
        ),
      ).toBe(false);
    }
    expect(
      playlistWithinLimits(
        enc("#EXTM3U\n#EXTINF:4,\na.mp4\n#EXT-X-ENDLIST:a=b"),
      ),
    ).toBe(false);
  });
});

describe("short segment names (#485)", () => {
  const MEDIA = "https://a.example:8096/videos/1/main.m3u8?k=1";
  const query = `?p=${"x".repeat(500)}`;
  const playlist = [
    "#EXTM3U",
    "#EXTINF:3.000000, nodesc",
    `hls1/main/0.ts${query}`,
    "#EXTINF:3.000000, nodesc",
    "/absolute/1.ts",
    "#EXTINF:3.000000, nodesc",
    "../up/2.ts",
    "#EXT-X-ENDLIST",
  ].join("\n");

  const load = async (text: string) => {
    const fetched: string[] = [];
    const plugin = makeShakaFetch({
      fetch: async (url) => {
        fetched.push(url);
        return okResponse(new TextEncoder().encode(text).buffer as ArrayBuffer);
      },
      headers: {},
      playlistUrl: MEDIA,
      operation: (promise, abort) => ({ promise, abort }),
      error: (failure) => new Error(failure.kind),
    });
    const answer = await plugin(MEDIA, { uris: [MEDIA] }, MANIFEST_REQUEST)
      .promise;
    return {
      plugin,
      fetched,
      text: new TextDecoder().decode(new Uint8Array(answer.data)),
    };
  };

  it("hands Shaka short names and fetches what the server wrote", async () => {
    const { plugin, fetched, text } = await load(playlist);
    expect(text).toBe(
      playlist.replace(`hls1/main/0.ts${query}`, "sbseg-0-0.ts"),
    );
    const short = "https://a.example:8096/videos/1/sbseg-0-0.ts";
    const answer = await plugin(short, { uris: [short] }, SEGMENT_REQUEST)
      .promise;
    expect(answer.uri).toBe(short);
    expect(fetched[1]).toBe(
      `https://a.example:8096/videos/1/hls1/main/0.ts${query}`,
    );
  });

  it("keeps its names across loads, reads CRLF, and leaves other addresses", async () => {
    const { plugin, fetched, text } = await load(
      playlist.replace(/\n/g, "\r\n"),
    );
    expect(text).toContain("\n/absolute/1.ts\n");
    expect(text).toContain("\n../up/2.ts\n");
    const again = await plugin(MEDIA, { uris: [MEDIA] }, MANIFEST_REQUEST)
      .promise;
    expect(new TextDecoder().decode(new Uint8Array(again.data))).toContain(
      "sbseg-0-0.ts",
    );
    // A file of the same name in another folder is the server's own.
    const other = "https://a.example:8096/elsewhere/sbseg-0-0.ts";
    await plugin(other, { uris: [other] }, SEGMENT_REQUEST).promise;
    expect(fetched[fetched.length - 1]).toBe(other);
  });

  it("leaves an address with a # or a dot folder as written", async () => {
    const text = [
      "#EXTM3U",
      "#EXTINF:3,",
      "0.ts#part",
      "#EXTINF:3,",
      "a/./b.ts",
      "#EXTINF:3,",
      "a/../c.ts",
      "#EXT-X-ENDLIST",
    ].join("\n");
    expect((await load(text)).text).toBe(text);
  });

  it("refuses a segment whose full address is too long", async () => {
    const long = `#EXTM3U\n#EXTINF:3,\n0.ts?${"x".repeat(MAX_REQUEST_URI)}\n#EXT-X-ENDLIST`;
    const { plugin, fetched } = await load(long);
    const short = "https://a.example:8096/videos/1/sbseg-0-0.ts";
    await expect(
      plugin(short, { uris: [short] }, SEGMENT_REQUEST).promise,
    ).rejects.toThrow("refused");
    expect(fetched).toHaveLength(1);
  });

  it("leaves a master playlist's variant alone", async () => {
    const master = "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\nmain.m3u8?a=1\n";
    expect((await load(master)).text).toBe(master);
  });
});
