// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import {
  createServer,
  type IncomingMessage,
  type Server as HttpServer,
  type ServerResponse,
} from "node:http";

import { createFetchTransport } from "../fetchTransport";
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

  expect(result).toEqual({
    kind: "response",
    status: 200,
    location: null,
    body: "hello",
  });
  expect(paths).toEqual(["/ok"]);
});

test("a body past its cap is not read to the end", async () => {
  const result = await createFetchTransport().send(request("/large"));

  expect(result).toEqual({ kind: "tooLarge", status: 200 });
});

test("a 302 is handed back and its target is never requested", async () => {
  const result = await createFetchTransport().send(request("/redirect"));

  expect(result).toEqual({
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

  expect(result).toEqual({ kind: "failure", why: "other" });
  expect(JSON.stringify(result)).not.toContain("secret");
});
