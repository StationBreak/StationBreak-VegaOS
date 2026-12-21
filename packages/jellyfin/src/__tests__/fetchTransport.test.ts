// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import {
  createServer,
  type IncomingMessage,
  type Server as HttpServer,
  type ServerResponse,
} from "node:http";

import { createFetchTransport } from "../fetchTransport";
import { sameOrigin } from "../origin";
import type { RawRequest } from "../rawTransport";

const MAX_BODY_BYTES = 64;

let server: HttpServer;
let port = 0;
let base = "";
let paths: string[] = [];

function handle(request: IncomingMessage, response: ServerResponse): void {
  const path = request.url ?? "";
  paths.push(path);
  switch (path) {
    case "/ok":
      response.writeHead(200, { "Content-Type": "text/plain" });
      response.end("hello");
      return;
    case "/large":
      response.writeHead(200, { "Content-Type": "text/plain" });
      response.end("x".repeat(5000));
      return;
    case "/redirect":
      response.writeHead(302, { Location: `${base}/ok` });
      response.end();
      return;
    case "/binary":
      response.writeHead(200, { "Content-Type": "video/mp4" });
      // Not valid UTF-8: any text decoding would change these bytes.
      response.end(Buffer.from([0xff, 0xfe, 0x00, 0x80, 0xc3, 0x28, 0x47]));
      return;
    case "/slow":
      // Never answers: the client's own timeout has to end the call.
      return;
    default:
      response.writeHead(404);
      response.end();
  }
}

beforeAll(async () => {
  server = createServer(handle);
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      resolve();
    });
  });
  const listening = server.address();
  port =
    typeof listening === "object" && listening !== null ? listening.port : 0;
  base = `http://127.0.0.1:${port}`;
});

beforeEach(() => {
  paths = [];
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => {
    server.close(() => {
      resolve();
    });
  });
});

function request(path: string, timeoutMs = 5_000): RawRequest {
  return {
    method: "GET",
    url: `${base}${path}`,
    headers: { Accept: "text/plain" },
    body: null,
    timeoutMs,
    maxBodyBytes: MAX_BODY_BYTES,
  };
}

/** A port on loopback that nothing listens on any more. */
async function closedPort(): Promise<number> {
  const closed = createServer();
  await new Promise<void>((resolve) => {
    closed.listen(0, "127.0.0.1", () => {
      resolve();
    });
  });
  const listening = closed.address();
  const found =
    typeof listening === "object" && listening !== null ? listening.port : 0;
  await new Promise<void>((resolve, reject) => {
    closed.close((error) => {
      if (error === undefined) resolve();
      else reject(error);
    });
  });
  return found;
}

test("a 200 answer is read in full", async () => {
  const result = await createFetchTransport().send(request("/ok"));

  expect(result).toMatchObject({
    kind: "response",
    status: 200,
    location: null,
    body: "hello",
  });
  expect(paths).toEqual(["/ok"]);
});

test("a body past its cap is not read to the end", async () => {
  const result = await createFetchTransport().send(request("/large"));

  expect(result).toMatchObject({ kind: "tooLarge", status: 200 });
  // It says where it came from, like any answer: an over-size answer is checked for another origin too.
  expect(result.kind === "tooLarge" ? result.finalUrl : undefined).toEqual(
    expect.stringContaining("/large"),
  );
});

test("a 302 is handed back and its target is never requested", async () => {
  const result = await createFetchTransport().send(request("/redirect"));

  expect(result).toMatchObject({
    kind: "response",
    status: 302,
    location: `${base}/ok`,
    body: "",
  });
  expect(paths).toEqual(["/redirect"]);
});

test("a refused connection is a refused failure", async () => {
  const nowhere = await closedPort();
  const result = await createFetchTransport().send({
    ...request("/"),
    url: `http://127.0.0.1:${nowhere}/`,
  });

  expect(result).toEqual({ kind: "failure", why: "refused" });
});

test("a server that never answers is a timeout", async () => {
  const result = await createFetchTransport().send(request("/slow", 200));

  expect(result).toEqual({ kind: "failure", why: "timeout" });
});

test("a failure with no code carries nothing of the request", async () => {
  const failing = (): Promise<Response> =>
    Promise.reject(
      new Error("request to https://secret.example/?tok=1 failed"),
    );
  const transport = createFetchTransport(failing as unknown as typeof fetch);

  const result = await transport.send({
    method: "GET",
    url: `${base}/ok`,
    headers: {},
    body: null,
    timeoutMs: 1_000,
    maxBodyBytes: MAX_BODY_BYTES,
  });

  expect(result).toEqual({ kind: "failure", why: "unnamed" });
  expect(JSON.stringify(result)).not.toContain("secret");
});

describe("review hardening (fake fetch)", () => {
  const URL_ASKED = "https://media.example/System/Info/Public";
  const request = {
    method: "GET" as const,
    url: URL_ASKED,
    headers: { Accept: "application/json" },
    body: null,
    timeoutMs: 1000,
    maxBodyBytes: 1024,
  };
  const fake = (
    r: Partial<Response> & { status: number },
    seen?: RequestInit[],
  ) =>
    createFetchTransport(((_url: string, init?: RequestInit) => {
      if (seen !== undefined && init !== undefined) seen.push(init);
      return Promise.resolve({
        headers: new Headers(),
        url: URL_ASKED,
        redirected: false,
        type: "basic",
        body: null,
        text: () => Promise.resolve("{}"),
        ...r,
      } as unknown as Response);
    }) as typeof fetch);

  test("an answer from another URL is an ordinary answer that reports where it came from", async () => {
    const result = await fake({
      status: 200,
      url: "https://other.example/System/Info/Public",
    }).send(request);
    expect(result).toEqual({
      kind: "response",
      status: 200,
      location: null,
      body: "{}",
      finalUrl: "https://other.example/System/Info/Public",
    });
  });

  test("an answer with no URL, or an X-Request-URL header, reports no final URL (null): never trusted", async () => {
    for (const url of ["", undefined, null]) {
      const r = await fake({
        status: 200,
        url: url as unknown as string,
      }).send(request);
      expect(r).toMatchObject({ status: 200, finalUrl: null });
    }
    const spoofed = await fake({
      status: 200,
      url: URL_ASKED,
      headers: new Headers({ "X-Request-URL": URL_ASKED }),
    }).send(request);
    expect(spoofed).toMatchObject({ status: 200, finalUrl: null });
  });

  test("an answer from the URL asked for reports it, host case and all", async () => {
    const result = await fake({ status: 200, url: URL_ASKED }).send(request);
    expect(result).toEqual({
      kind: "response",
      status: 200,
      location: null,
      body: "{}",
      finalUrl: URL_ASKED,
    });
    const hostCase = await fake({
      status: 200,
      url: "https://MEDIA.example/System/Info/Public",
    }).send(request);
    expect(hostCase).toMatchObject({
      status: 200,
      finalUrl: "https://MEDIA.example/System/Info/Public",
    });
  });

  test("redirected: true ending on another path of the same origin reports that path", async () => {
    const result = await fake({
      status: 200,
      redirected: true,
      url: "https://media.example/web/index.html",
    }).send(request);
    expect(result).toMatchObject({
      status: 200,
      body: "{}",
      finalUrl: "https://media.example/web/index.html",
    });
  });

  test("redirected: true ending on the very URL asked for (A to B to A) is not trusted: null", async () => {
    const result = await fake({ status: 200, redirected: true }).send(request);
    expect(result).toMatchObject({ status: 200, finalUrl: null });
  });

  test("the app passes no cache option, so nothing adds a cache-buster; one that appears is reported as it is", async () => {
    const busted = `${URL_ASKED}?_=1700000000`;
    const plain = await fake({ status: 200, url: busted }).send(request);
    expect(plain).toMatchObject({ status: 200, finalUrl: busted });
    const loop = await fake({
      status: 200,
      url: busted,
      redirected: true,
    }).send(request);
    expect(loop).toMatchObject({ status: 200, finalUrl: busted });
  });

  test("a 3xx or an opaque redirect is still handed back as a redirect with no body", async () => {
    const three = await fake({ status: 307 }).send(request);
    expect(three).toMatchObject({ status: 307, body: "" });
    const opaque = await fake({
      status: 0,
      type: "opaqueredirect",
    } as never).send(request);
    expect(opaque).toMatchObject({ status: 302, location: null, body: "" });
  });

  test("redirect: manual and credentials: omit are passed, and no cache option", async () => {
    const seen: RequestInit[] = [];
    await fake({ status: 200 }, seen).send(request);
    expect(seen[0].redirect).toBe("manual");
    expect(seen[0].credentials).toBe("omit");
    expect(seen[0].cache).toBeUndefined();
  });

  test("a GET is not Redirected on a fetch that adds a cache-buster for no-store (React Native's whatwg-fetch)", async () => {
    // whatwg-fetch appends `_=<time>` to a GET's URL when `cache` is no-store or no-cache, and response.url is that URL.
    const transport = createFetchTransport(((
      url: string,
      init: RequestInit,
    ) => {
      const busted =
        init.cache === "no-store" || init.cache === "no-cache"
          ? `${url}${url.includes("?") ? "&" : "?"}_=1`
          : url;
      return Promise.resolve({
        status: 200,
        url: busted,
        type: "basic",
        redirected: false,
        body: null,
        headers: new Headers({ "Content-Length": "2" }),
        text: () => Promise.resolve("{}"),
      } as unknown as Response);
    }) as unknown as typeof fetch);
    const answer = await transport.send(request);
    // Honest about where it came from: the cache-buster is in the reported URL, which the caller's origin check ignores.
    expect(answer).toMatchObject({ status: 200, body: "{}" });
  });

  test("every request asks caches not to store it, in a header", async () => {
    const seen: RequestInit[] = [];
    await fake({ status: 200 }, seen).send(request);
    expect((seen[0].headers as Record<string, string>)["Cache-Control"]).toBe(
      "no-store",
    );
  });

  test("with no stream, a declared or actual size over the cap is too large", async () => {
    const declared = createFetchTransport((() =>
      Promise.resolve({
        status: 200,
        url: URL_ASKED,
        type: "basic",
        redirected: false,
        body: null,
        headers: new Headers({ "Content-Length": "99999" }),
        text: () => Promise.resolve("x"),
      } as unknown as Response)) as typeof fetch);
    expect((await declared.send(request)).kind).toBe("tooLarge");
    const actual = fake({
      status: 200,
      text: () => Promise.resolve("x".repeat(2000)),
    });
    expect((await actual.send(request)).kind).toBe("tooLarge");
  });

  test("a body that fails after the server answered is final ('other'), never the code-less failure that lets a bare address try http", async () => {
    const codeless = () => new TypeError("Network request failed");
    const cut = await fake({
      status: 200,
      text: () => Promise.reject(codeless()),
    }).send(request);
    expect(cut).toEqual({ kind: "failure", why: "other" });
    const stream = await fake({
      status: 200,
      body: {
        getReader: () => ({
          read: () => Promise.reject(codeless()),
          cancel: () => Promise.resolve(),
          releaseLock: () => undefined,
        }),
      } as unknown as Response["body"],
    }).send(request);
    expect(stream).toEqual({ kind: "failure", why: "other" });
    // Whatever code it carries, a failure after the answer never reads as a kind that lets a bare address try http.
    for (const code of [
      "ECONNREFUSED",
      "ENETUNREACH",
      "EHOSTUNREACH",
      "ERR_SSL_WRONG_VERSION_NUMBER",
    ]) {
      const late = await fake({
        status: 200,
        text: () => Promise.reject({ code }),
      }).send(request);
      expect(late).toEqual({ kind: "failure", why: "other" });
    }
    // An abort during the body is still a timeout.
    const aborted = await fake({
      status: 200,
      text: () =>
        Promise.reject(Object.assign(new Error("x"), { name: "AbortError" })),
    }).send(request);
    expect(aborted).toEqual({ kind: "failure", why: "timeout" });
  });

  test("a thrown value whose accessors throw reads other and never escapes the transport", async () => {
    const hostile = new Proxy(
      {},
      {
        get: () => {
          throw new Error("boom");
        },
      },
    );
    const result = await createFetchTransport((() =>
      Promise.reject(hostile)) as typeof fetch).send(request);
    expect(result).toEqual({ kind: "failure", why: "other" });
  });

  test("only a value with no code, no errors and no cause is unnamed; every other shape is final or named", async () => {
    const failing = (error: unknown) =>
      createFetchTransport((() => Promise.reject(error)) as typeof fetch);
    const why = async (error: unknown) => {
      const r = await failing(error).send(request);
      return r.kind === "failure" ? r.why : "not-a-failure";
    };
    expect(await why(new TypeError("Network request failed"))).toBe("unnamed");
    for (const cause of [{}, new Error("certificate expired"), "text"]) {
      expect(await why({ cause })).toBe("other");
    }
    // a top-level AggregateError whose own errors carry codes
    expect(await why({ errors: [{ code: "ECONNRESET" }] })).toBe("other");
    expect(await why({ errors: [{ code: "ECONNREFUSED" }] })).toBe("refused");
    expect(await why({ errors: [] })).toBe("other");
    expect(await why({ errors: [{}] })).toBe("other");
    // a code at cause.cause
    expect(await why({ cause: { cause: { code: "ECONNRESET" } } })).toBe(
      "other",
    );
    expect(await why({ cause: { cause: { code: "ECONNREFUSED" } } })).toBe(
      "refused",
    );
    // a cause that goes deeper without any code
    expect(await why({ cause: { cause: new Error("x") } })).toBe("other");
  });

  test("EPROTO and other TLS alerts are a handshake failure, never a fallback; a mixed aggregate is other", async () => {
    const failing = (error: unknown) =>
      createFetchTransport((() => Promise.reject(error)) as typeof fetch);
    const why = async (error: unknown) => {
      const r = await failing(error).send(request);
      return r.kind === "failure" ? r.why : "not-a-failure";
    };
    expect(
      await why(
        Object.assign(new TypeError("x"), { cause: { code: "EPROTO" } }),
      ),
    ).toBe("tls-handshake");
    expect(await why({ code: "ERR_SSL_TLSV1_ALERT_PROTOCOL_VERSION" })).toBe(
      "tls-handshake",
    );
    expect(await why({ code: "ERR_SSL_WRONG_VERSION_NUMBER" })).toBe("not-tls");
    expect(
      await why({
        cause: { errors: [{ code: "ECONNREFUSED" }, { code: "ETIMEDOUT" }] },
      }),
    ).toBe("other");
    // A code this port does not recognise is final, never the code-less failure that lets a bare address try http.
    for (const code of [
      "ECONNRESET",
      "CERT_REVOKED",
      "UNABLE_TO_GET_ISSUER_CERT",
      "ERR_TLS_RENEGOTIATION_DISABLED",
      "ESOMETHINGNEW",
    ]) {
      expect(await why({ code })).toBe("other");
      expect(await why({ cause: { code } })).toBe("other");
    }
    expect(await why(new TypeError("Network request failed"))).toBe("unnamed");
    expect(
      await why({ cause: { errors: [{ code: "ECONNREFUSED" }, {}] } }),
    ).toBe("other");
    expect(
      await why({
        cause: { errors: [{ code: "ECONNREFUSED" }, { code: "ECONNREFUSED" }] },
      }),
    ).toBe("refused");
  });
});

describe("as bytes", () => {
  test("a body is handed back byte for byte, never decoded", async () => {
    const result = await createFetchTransport().send({
      ...request("/binary"),
      as: "bytes",
    });

    expect(result.kind).toBe("response");
    if (result.kind !== "response") return;
    expect(result.body).toBe("");
    expect(Array.from(result.bytes ?? [])).toEqual([
      0xff, 0xfe, 0x00, 0x80, 0xc3, 0x28, 0x47,
    ]);
  });

  test("a body past its cap is refused", async () => {
    const result = await createFetchTransport().send({
      ...request("/large"),
      as: "bytes",
    });

    expect(result).toMatchObject({ kind: "tooLarge", status: 200 });
  });

  test("a redirect is handed back with no bytes and its target is never requested", async () => {
    const result = await createFetchTransport().send({
      ...request("/redirect"),
      as: "bytes",
    });

    expect(result).toMatchObject({
      kind: "response",
      status: 302,
      location: `${base}/ok`,
      body: "",
    });
    expect(paths).toEqual(["/redirect"]);
  });
});

describe("as bytes on a platform with no body stream", () => {
  const URL_ASKED = "http://127.0.0.1:1/segment";
  const PAYLOAD = new Uint8Array([1, 2, 3, 4]);

  // React Native's fetch: no `body`, an `arrayBuffer()`, and the headers as sent.
  function streamless(headers: Record<string, string>): typeof fetch {
    return (() =>
      Promise.resolve({
        status: 200,
        url: URL_ASKED,
        type: "default",
        redirected: false,
        headers: new Headers(headers),
        body: null,
        arrayBuffer: () => Promise.resolve(PAYLOAD.buffer),
      })) as unknown as typeof fetch;
  }

  const ask = (fetchImpl: typeof fetch, allow?: boolean, max = 100) =>
    createFetchTransport(fetchImpl, {
      allowBytesWithoutContentLength: allow,
    }).send({
      method: "GET",
      url: URL_ASKED,
      headers: {},
      body: null,
      timeoutMs: 1000,
      maxBodyBytes: max,
      as: "bytes",
    });

  test("a bytes request asks for identity encoding; a text request does not", async () => {
    const seen: RequestInit[] = [];
    const record = ((_url: string, init: RequestInit) => {
      seen.push(init);
      return Promise.resolve({
        status: 200,
        url: URL_ASKED,
        type: "default",
        redirected: false,
        headers: new Headers({ "Content-Length": "4" }),
        body: null,
        arrayBuffer: () => Promise.resolve(PAYLOAD.buffer),
        text: () => Promise.resolve(""),
      });
    }) as unknown as typeof fetch;
    await ask(record);
    await createFetchTransport(record).send({
      method: "GET",
      url: URL_ASKED,
      headers: {},
      body: null,
      timeoutMs: 1000,
      maxBodyBytes: 100,
    });
    const encoding = (i: RequestInit) =>
      (i.headers as Record<string, string>)["Accept-Encoding"];
    expect(encoding(seen[0])).toBe("identity");
    expect(encoding(seen[1])).toBeUndefined();
  });

  test("an answer with no Content-Length is refused by default", async () => {
    expect(await ask(streamless({}))).toMatchObject({
      kind: "tooLarge",
      status: 200,
    });
  });

  test("an unusable Content-Length counts as none", async () => {
    expect(await ask(streamless({ "Content-Length": "4abc" }))).toMatchObject({
      kind: "tooLarge",
      status: 200,
    });
  });

  test("with the option set, an answer with no Content-Length is read", async () => {
    const result = await ask(streamless({}), true);
    expect(result.kind).toBe("response");
    if (result.kind !== "response") return;
    expect(Array.from(result.bytes ?? [])).toEqual([1, 2, 3, 4]);
  });

  test("a Content-Length within the cap is read, whatever the option", async () => {
    for (const allow of [undefined, false, true]) {
      const result = await ask(streamless({ "Content-Length": "4" }), allow);
      expect(result.kind).toBe("response");
    }
  });

  test("a Content-Length past the cap is refused, whatever the option", async () => {
    for (const allow of [undefined, false, true]) {
      expect(
        await ask(streamless({ "Content-Length": "101" }), allow),
      ).toMatchObject({ kind: "tooLarge", status: 200 });
    }
  });

  test("a body past the cap that the declared length did not show is refused after the read", async () => {
    expect(
      await ask(streamless({ "Content-Length": "4" }), true, 3),
    ).toMatchObject({
      kind: "tooLarge",
      status: 200,
    });
  });
});

// An abort signal from the caller (the reporter gives up on a call, #143): it ends the call as a timeout, leaves no
// request running, and never carries a reason into the result. A double for `fetch` records the signal it is given.
describe("an abort signal from the caller", () => {
  interface Seen {
    signals: AbortSignal[];
    calls: number;
  }

  /** A `fetch` that never answers and rejects with an AbortError when the signal it was given aborts. */
  function hangingFetch(): { fetchImpl: typeof fetch; seen: Seen } {
    const seen: Seen = { signals: [], calls: 0 };
    const fetchImpl = ((_url: unknown, init?: RequestInit) => {
      seen.calls += 1;
      const signal = init?.signal as AbortSignal;
      seen.signals.push(signal);
      return new Promise((_resolve, reject) => {
        signal.addEventListener("abort", () => {
          const error = new Error(
            "synthetic abort with https://media.example/x?api_key=secret",
          );
          error.name = "AbortError";
          reject(error);
        });
      });
    }) as typeof fetch;
    return { fetchImpl, seen };
  }

  function withSignal(signal: AbortSignal): RawRequest {
    return { ...request("/slow", 60_000), signal };
  }

  test("aborting it aborts the request fetch was given, and the call ends as a timeout with no message", async () => {
    const { fetchImpl, seen } = hangingFetch();
    const caller = new AbortController();
    const pending = createFetchTransport(fetchImpl).send(
      withSignal(caller.signal),
    );
    await Promise.resolve();
    expect(seen.signals[0].aborted).toBe(false);
    caller.abort();
    expect(seen.signals[0].aborted).toBe(true);
    expect(await pending).toEqual({ kind: "failure", why: "timeout" });
  });

  test("a fetch that ignores the abort still ends as a timeout (#271)", async () => {
    const stuck = (() => new Promise(() => undefined)) as typeof fetch;
    const result = await createFetchTransport(stuck).send(request("/slow", 20));
    expect(result).toEqual({ kind: "failure", why: "timeout" });
  });

  test("an already-aborted signal sends nothing", async () => {
    const { fetchImpl, seen } = hangingFetch();
    const caller = new AbortController();
    caller.abort();
    const result = await createFetchTransport(fetchImpl).send(
      withSignal(caller.signal),
    );
    expect(seen.calls).toBe(0);
    expect(result).toEqual({ kind: "failure", why: "timeout" });
  });

  test("its listener is removed once the call is over, so a long-lived signal collects none", async () => {
    const caller = new AbortController();
    let added = 0;
    let removed = 0;
    const add = caller.signal.addEventListener.bind(caller.signal);
    const remove = caller.signal.removeEventListener.bind(caller.signal);
    caller.signal.addEventListener = ((...args: Parameters<typeof add>) => {
      added += 1;
      add(...args);
    }) as typeof add;
    caller.signal.removeEventListener = ((
      ...args: Parameters<typeof remove>
    ) => {
      removed += 1;
      remove(...args);
    }) as typeof remove;
    const answers = (() =>
      Promise.resolve(
        new Response("ok", { status: 200 }),
      )) as unknown as typeof fetch;
    const result = await createFetchTransport(answers).send(
      withSignal(caller.signal),
    );
    expect(result.kind).toBe("response");
    expect(added).toBeGreaterThan(0);
    expect(removed).toBe(added);
  });
});

// The URL comparison behind `finalUrlOf` / the `Location` guard, seen through a 3xx: `Location` is passed on only when the
// answer's URL is the very URL asked for. Pins the comparison for edge-case inputs (#268). It was
// first written against the old string splitter; it now follows parseHttpUrl, so the rows differ from the old splitter in
// these ways only: a default port spelled out, or a bare host against `/`, is now the same URL; a bare-host query
// (`https://h?x=a`) is now compared case-sensitively (the old splitter lowercased it, and also cut the host at a `/` inside
// that query); and a URL parseHttpUrl refuses (userinfo, another scheme, backslash, trailing-dot host) is never the same as anything.
describe("same-URL comparison edge cases", () => {
  const cases: ReadonlyArray<readonly [string, string, string, boolean]> = [
    ["identical", "https://h.example/a", "https://h.example/a", true],
    ["scheme case", "https://h.example/a", "HTTPS://h.example/a", true],
    ["host case", "https://h.example/a", "https://H.EXAMPLE/a", true],
    ["http vs https", "http://h.example/a", "https://h.example/a", false],
    [
      "https default port explicit",
      "https://h.example/a",
      "https://h.example:443/a",
      true,
    ],
    [
      "http default port explicit",
      "http://h.example/a",
      "http://h.example:80/a",
      true,
    ],
    [
      "different port",
      "https://h.example/a",
      "https://h.example:8443/a",
      false,
    ],
    ["trailing slash", "https://h.example/a", "https://h.example/a/", false],
    ["bare host vs root", "https://h.example", "https://h.example/", true],
    ["path case", "https://h.example/a", "https://h.example/A", false],
    [
      "query differs",
      "https://h.example/a?x=1",
      "https://h.example/a?x=2",
      false,
    ],
    ["query case", "https://h.example/a?x=a", "https://h.example/a?x=A", false],
    ["query vs none", "https://h.example/a", "https://h.example/a?x=1", false],
    [
      "fragment differs",
      "https://h.example/a#f",
      "https://h.example/a#g",
      false,
    ],
    [
      "query on bare host, case",
      "https://h.example?x=a",
      "https://h.example?x=A",
      false,
    ],
    ["userinfo differs", "https://h.example/a", "https://u@h.example/a", false],
    ["userinfo equal", "https://u@h.example/a", "https://u@h.example/a", false],
    ["@ in path", "https://h.example/a@b", "https://h.example/a@b", true],
    ["ipv6", "https://[::1]/a", "https://[::1]/a", true],
    ["ipv6 case", "https://[ABCD::1]/a", "https://[abcd::1]/a", true],
    ["ipv6 default port", "https://[::1]/a", "https://[::1]:443/a", true],
    ["trailing-dot host", "https://h.example/a", "https://h.example./a", false],
    [
      "trailing-dot both",
      "https://h.example./a",
      "https://h.example./a",
      false,
    ],
    [
      "percent-encoded path case",
      "https://h.example/%7e",
      "https://h.example/%7E",
      false,
    ],
    [
      "percent-encoded host",
      "https://h.example/a",
      "https://h%2eexample/a",
      false,
    ],
    ["other scheme equal", "ftp://h.example/a", "ftp://h.example/a", false],
    [
      "backslash equal",
      "https://h.example\\x/a",
      "https://h.example\\x/a",
      false,
    ],
  ];
  test.each(cases)("%s", async (_name, asked, ended, same) => {
    const transport = createFetchTransport((() =>
      Promise.resolve({
        status: 302,
        headers: new Headers({ Location: "https://next.example/" }),
        url: ended,
        redirected: false,
        type: "basic",
        body: null,
      } as unknown as Response)) as typeof fetch);
    const result = await transport.send({
      method: "GET",
      url: asked,
      headers: {},
      body: null,
      timeoutMs: 1000,
      maxBodyBytes: 1024,
    });
    expect(result).toMatchObject({
      location: same ? "https://next.example/" : null,
    });
  });
});

// The same comparison on its other use, `finalUrlOf`: a platform that says `redirected` and ends where it began is not trusted.
describe("redirected: true ending on the URL asked for", () => {
  const send = (asked: string, ended: string) =>
    createFetchTransport((() =>
      Promise.resolve({
        status: 200,
        headers: new Headers(),
        url: ended,
        redirected: true,
        type: "basic",
        body: null,
        text: () => Promise.resolve("{}"),
      } as unknown as Response)) as typeof fetch).send({
      method: "GET",
      url: asked,
      headers: {},
      body: null,
      timeoutMs: 1000,
      maxBodyBytes: 1024,
    });

  test("the same URL with the default port spelled out is a round trip: null", async () => {
    const r = await send("https://h.example/a", "https://h.example:443/a");
    expect(r).toMatchObject({ status: 200, finalUrl: null });
  });

  test("an unparseable URL equal to itself is reported, and the origin check still rejects it", async () => {
    const url = "https://u@h.example/a";
    const r = await send(url, url);
    expect(r).toMatchObject({ status: 200, finalUrl: url });
    // apiClient's gate: `finalUrl === null || !sameOrigin(url, finalUrl)` is a crossing.
    expect(sameOrigin(url, url)).toBe(false);
  });
});
