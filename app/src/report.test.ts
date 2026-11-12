import { conditions, postFocus, postReport } from "./report";
import type { EngineRun } from "./runEngine";

declare const global: { __DEV__: boolean; fetch: unknown };

// A server run as the screens hold it. The names are sentinels: none may reach the report.
const run = {
  librarySize: 472,
  itemCount: 470,
  finalised: true,
  channels: [
    { number: 1, name: "SENTINEL-CHANNEL-NAME", nowPlaying: "SENTINEL-TITLE" },
    { number: 2, name: "Other", nowPlaying: null },
  ],
  timings: { snapshotMs: 1, planMs: 2, daysMs: 3 },
} as unknown as EngineRun;

describe("the debug report", () => {
  const dev = global.__DEV__;
  const realFetch = global.fetch;
  let fetchMock: jest.Mock;
  beforeEach(() => {
    fetchMock = jest.fn(() => Promise.resolve({}));
    global.fetch = fetchMock;
  });
  afterEach(() => {
    global.__DEV__ = dev;
    global.fetch = realFetch;
  });

  it("sends nothing in a release build", async () => {
    global.__DEV__ = false;
    await postReport(conditions("test"), [{ label: "server", run }]);
    await postFocus(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends counts and timings only in a debug build", async () => {
    global.__DEV__ = true;
    await postReport(conditions("test"), [{ label: "server", run }]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const body = String(
      (fetchMock.mock.calls[0] as [string, { body: string }])[1].body,
    );
    expect(body).not.toContain("SENTINEL");
    const sent = JSON.parse(body) as { runs: Record<string, unknown>[] };
    expect(Object.keys(sent.runs[0]).sort()).toEqual([
      "channels",
      "finalised",
      "items",
      "label",
      "librarySize",
      "playing",
      "timings",
    ]);
    expect(sent.runs[0]).toMatchObject({ channels: 2, playing: 1 });
  });
});
