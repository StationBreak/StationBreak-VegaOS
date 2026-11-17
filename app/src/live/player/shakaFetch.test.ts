// Tests for the Shaka scheme plugin. Fakes only: Shaka itself is never imported (Jest cannot load it). The app's fetch
// is a fake that records its calls, the abortable operation is a plain object, and the error carries its failure so a
// test can read it.

import type { StreamFetch, StreamResponse } from "../streamFetch";
import type {
  ShakaFailure,
  ShakaRequestLike,
  ShakaSchemePlugin,
} from "./shakaFetch";
import {
  MAX_PLAYLIST_LINES,
  MAX_SEGMENTS,
  MAX_VARIANT_TAGS,
  httpOrigin,
  makeShakaFetch,
  playlistWithinLimits,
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
  readonly init: { readonly headers: Readonly<Record<string, string>> };
}

interface Harness {
  /** The plugin under test, as Shaka would call it. */
  readonly plugin: ShakaSchemePlugin;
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
    operation: (promise, onAbort) => ({ promise, abort: onAbort }),
    error: (failure) => Object.assign(new Error("fixed"), { failure }),
  });

  return { plugin, calls, bodyReads: () => bodyReads };
}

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
  it("fetches a same-origin uri through the app's fetch and answers Shaka's shape", async () => {
    const h = harness(PLAYLIST, () => Promise.resolve(okResponse(DATA)));

    const response = await h.plugin(URI, REQUEST).promise;

    expect(h.calls).toHaveLength(1);
    expect(h.calls[0].url).toBe(URI);
    expect(h.calls[0].init.headers).toBe(HEADERS);
    // Exactly one field: Shaka's own request headers and `initSegment` are never passed on.
    expect(Object.keys(h.calls[0].init)).toEqual(["headers"]);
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
    expect(Object.keys(h.calls[0].init)).toEqual(["headers"]);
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
    ).join("\n");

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
      ).join("\r");
    expect(playlistWithinLimits(bytes(cr(3)))).toBe(true);
    expect(playlistWithinLimits(bytes(cr(MAX_SEGMENTS + 1)))).toBe(false);
    expect(playlistWithinLimits(bytes("\r".repeat(MAX_PLAYLIST_LINES)))).toBe(
      false,
    );
    // Only the first entry ends in "\n"; the bad duration is in a CR-only line.
    expect(
      playlistWithinLimits(
        bytes("#EXTM3U\n#EXTINF:4,\na.mp4\r#EXTINF:999,\rb.mp4"),
      ),
    ).toBe(false);
    // "\r\n" is one line break, not two.
    const crlf = "\r\n".repeat(MAX_PLAYLIST_LINES - 2);
    expect(playlistWithinLimits(bytes(crlf))).toBe(true);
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
    expect(
      playlistWithinLimits(
        bytes('#EXTM3U\n#ext-x-define:NAME="v",VALUE="x"\n'),
      ),
    ).toBe(false);
  });

  it("bounds the variant and rendition tags Shaka multiplies", () => {
    const master = (tag: string, n: number): string =>
      "#EXTM3U\n" +
      Array.from(
        { length: n },
        (_, i) => `${tag}:BANDWIDTH=1,AUDIO="a"\nv${i}.m3u8`,
      ).join("\n");
    for (const tag of [
      "#EXT-X-STREAM-INF",
      "#EXT-X-MEDIA",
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
    // EXT-X-MEDIA-SEQUENCE is not a rendition.
    expect(
      playlistWithinLimits(
        bytes(
          "#EXTM3U\n" +
            "#EXT-X-MEDIA-SEQUENCE:0\n".repeat(MAX_VARIANT_TAGS + 5),
        ),
      ),
    ).toBe(true);
  });

  it("reads a duration exactly as Shaka does", () => {
    // Shaka reads "5 9" (up to the first comma) as NaN.
    expect(playlistWithinLimits(bytes("#EXTM3U\n#EXTINF:5 9,\na.mp4"))).toBe(
      false,
    );
    expect(playlistWithinLimits(bytes("#EXTM3U\n#EXTINF\na.mp4"))).toBe(false);
    expect(
      playlistWithinLimits(bytes("#EXTM3U\n#EXTINF:6.000000, nodesc\na.mp4")),
    ).toBe(true);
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
});
