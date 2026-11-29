import { startStallWatch } from "./debugStallWatch";

describe("the debug stall watch (a JS thread that did not answer, #85 sign-out)", () => {
  beforeEach(() => jest.useFakeTimers({ now: 1_000_000 }));
  afterEach(() => jest.useRealTimers());

  async function lines(run: () => void): Promise<string[]> {
    const printed: string[] = [];
    const spy = jest.spyOn(console, "log").mockImplementation((...args) => {
      printed.push(args.map(String).join(" "));
    });
    try {
      run();
    } finally {
      spy.mockRestore();
    }
    return printed.filter((l) => l.includes("jsheart"));
  }

  it("says nothing while the interval keeps its pace", async () => {
    const out = await lines(() => {
      const stop = startStallWatch();
      jest.advanceTimersByTime(10_000);
      stop();
    });
    expect(out).toEqual([]);
  });

  it("says the gap, in whole ms, when more than two seconds went missing between two runs", async () => {
    const out = await lines(() => {
      const stop = startStallWatch();
      jest.advanceTimersByTime(1000);
      // The thread was blocked: the clock moved on 6 s without the interval running.
      jest.setSystemTime(Date.now() + 6000);
      jest.advanceTimersByTime(1000);
      stop();
    });
    expect(out).toEqual(["[sb-debug] jsheart kind=stall n=7000"]);
  });

  it("stops when asked", async () => {
    const out = await lines(() => {
      const stop = startStallWatch();
      stop();
      jest.setSystemTime(Date.now() + 60_000);
      jest.advanceTimersByTime(5000);
    });
    expect(out).toEqual([]);
  });
});
