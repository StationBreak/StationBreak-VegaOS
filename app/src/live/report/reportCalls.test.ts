import { failure, ok, type ServerResult } from "@stationbreak/core";
import { createFetchTransport } from "@stationbreak/jellyfin";
import { reportingConfig } from "./reportingConfig";
import { ReportCalls } from "./reportCalls";

// The reporter gives up on a call after `callTimeout` and returns null; the call's request must not run on (#143). All
// data is synthetic.

const TIMEOUT = 5_000;

function make(): { calls: ReportCalls; lines: string[] } {
  const lines: string[] = [];
  const calls = new ReportCalls(
    reportingConfig({ callTimeout: TIMEOUT }),
    (line) => lines.push(line),
  );
  return { calls, lines };
}

/** A `fetch` that never answers and rejects with an AbortError when the signal it was given aborts. */
function hangingFetch(seen: AbortSignal[]): typeof fetch {
  return ((_url: unknown, init?: RequestInit) => {
    const signal = init?.signal as AbortSignal;
    seen.push(signal);
    return new Promise((_resolve, reject) => {
      signal.addEventListener("abort", () => {
        const error = new Error("synthetic");
        error.name = "AbortError";
        reject(error);
      });
    });
  }) as typeof fetch;
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe("ReportCalls.call", () => {
  it("aborts the signal its block was given when the timeout wins, before it answers null, and logs the timeout once", async () => {
    const { calls, lines } = make();
    let given: AbortSignal | undefined;
    const answer = calls.call<void>((signal) => {
      given = signal;
      return new Promise(() => {});
    });
    expect(given?.aborted).toBe(false);
    await jest.advanceTimersByTimeAsync(TIMEOUT - 1);
    expect(given?.aborted).toBe(false);
    await jest.advanceTimersByTimeAsync(1);
    expect(await answer).toBeNull();
    expect(given?.aborted).toBe(true);
    expect(lines).toEqual(["report error kind=timeout"]);
  });

  it("cuts a real request through the fetch transport when the timeout wins", async () => {
    const { calls, lines } = make();
    const seen: AbortSignal[] = [];
    const transport = createFetchTransport(hangingFetch(seen));
    const answer = calls.call<void>(async (signal) => {
      const result = await transport.send({
        method: "POST",
        url: "https://media.example/Sessions/Playing",
        headers: {},
        body: "{}",
        timeoutMs: 60_000,
        maxBodyBytes: 1024,
        signal,
      });
      return result.kind === "failure"
        ? failure({ kind: "Timeout", causes: [] })
        : ok(undefined);
    });
    await jest.advanceTimersByTimeAsync(0);
    expect(seen).toHaveLength(1);
    expect(seen[0].aborted).toBe(false);
    await jest.advanceTimersByTimeAsync(TIMEOUT);
    expect(await answer).toBeNull();
    // The request fetch was given is cut: nothing is left running under the transport's own 60 s timer.
    expect(seen[0].aborted).toBe(true);
    expect(lines).toEqual(["report error kind=timeout"]);
  });

  it("still ends at the timeout when its block ignores the signal, so a transport that cannot cut a request does not stall the reporter", async () => {
    const { calls } = make();
    const answer = calls.call<void>(() => new Promise(() => {}));
    await jest.advanceTimersByTimeAsync(TIMEOUT);
    expect(await answer).toBeNull();
  });

  it("does not abort a call that finishes in time", async () => {
    const { calls, lines } = make();
    let given: AbortSignal | undefined;
    const result = await calls.call<number>((signal) => {
      given = signal;
      return Promise.resolve<ServerResult<number>>(ok(7));
    });
    await jest.advanceTimersByTimeAsync(TIMEOUT * 2);
    expect(result).toBe(7);
    expect(given?.aborted).toBe(false);
    expect(lines).toEqual([]);
  });
});
