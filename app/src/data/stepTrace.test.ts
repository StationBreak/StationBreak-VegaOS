import { runAsync, type Steps } from "@stationbreak/core/src/engine/stepping";
import { debugStepObserver, SLOW_STEP_MS } from "./stepTrace";

// Debug evidence of which step of a paced run is long: a line for each step over SLOW_STEP_MS and, at the end of the run, the
// longest one. Fixed words (the label) and whole numbers only; a release build has no observer.

async function lines(run: () => Promise<unknown>): Promise<string[]> {
  const printed: string[] = [];
  const spy = jest.spyOn(console, "log").mockImplementation((...args) => {
    printed.push(args.map(String).join(" "));
  });
  try {
    await run();
  } finally {
    spy.mockRestore();
  }
  return printed.filter((l) => l.includes("step:") && !l.includes("step:w"));
}

/** Steps of the given lengths (ms by the pacing clock), labelled `l1`, `l2`, ... */
function runOf(lengths: readonly number[]) {
  let t = 0;
  function* work(): Steps<number> {
    let n = 0;
    for (const length of lengths) {
      t += length;
      n += 1;
      yield `l${n}`;
    }
    return n;
  }
  return () =>
    runAsync(work(), {
      pause: () => Promise.resolve(),
      now: () => t,
      observe: debugStepObserver,
    });
}

describe("the debug step observer", () => {
  it("says each step over the slow mark, and the longest step once at the end", async () => {
    const out = await lines(
      runOf([10, SLOW_STEP_MS + 120, 30, SLOW_STEP_MS + 900, 5]),
    );
    expect(out).toEqual([
      `[sb-debug] step:slow kind=l2 n=${SLOW_STEP_MS + 120}`,
      `[sb-debug] step:slow kind=l4 n=${SLOW_STEP_MS + 900}`,
      `[sb-debug] step:max kind=l4 n=${SLOW_STEP_MS + 900}`,
    ]);
  });

  it("a run with no slow step says only its longest", async () => {
    expect(await lines(runOf([3, 12, 7]))).toEqual([
      "[sb-debug] step:max kind=l2 n=12",
    ]);
  });

  it("a step exactly at the mark is not slow", async () => {
    const out = await lines(runOf([SLOW_STEP_MS]));
    expect(out).toEqual([`[sb-debug] step:max kind=l1 n=${SLOW_STEP_MS}`]);
  });

  it("each run has its own longest step (one observer per run)", async () => {
    const out = await lines(async () => {
      await runOf([40])();
      await runOf([8])();
    });
    expect(out).toEqual([
      "[sb-debug] step:max kind=l1 n=40",
      "[sb-debug] step:max kind=l1 n=8",
    ]);
  });

  it("prints no data: only the step words and numbers", async () => {
    const out = await lines(runOf([SLOW_STEP_MS + 1]));
    expect(out.join("\n")).not.toMatch(/http|api_key|[0-9a-f]{16}/);
  });

  it("says the steps' own time and the run's, so the pauses' cost is the difference (#464)", async () => {
    jest.useFakeTimers({ now: 0 });
    const printed: string[] = [];
    const spy = jest.spyOn(console, "log").mockImplementation((...args) => {
      printed.push(args.map(String).join(" "));
    });
    try {
      const observer = debugStepObserver();
      observer.step("l1", 30);
      observer.step("l2", 12);
      jest.advanceTimersByTime(100);
      observer.end();
    } finally {
      spy.mockRestore();
      jest.useRealTimers();
    }
    expect(printed).toContain("[sb-debug] step:work n=42");
    expect(printed).toContain("[sb-debug] step:wall n=100");
  });
});
