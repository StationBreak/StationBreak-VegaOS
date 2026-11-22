import {
  DEFAULT_PAUSE_REPORT_MAX_MS,
  DRAIN_CALLS,
  reportingConfig,
  type ReportingConfig,
} from "./reportingConfig";

// The checks of the playback reporting tunables (#144): each failing branch throws a RangeError with its own message.
// Synthetic numbers only.

const bad = (over: Partial<ReportingConfig>): void => {
  expect(() => reportingConfig(over)).toThrow(RangeError);
};

describe("reportingConfig", () => {
  it("constructs with the defaults, and with only startAfter overridden to 30000", () => {
    expect(reportingConfig()).toEqual({
      startAfter: 30_000,
      progressEvery: 30_000,
      playedThreshold: 0.9,
      callTimeout: 5_000,
      userDataAttempts: 3,
      markAttempts: 3,
      pauseReportMax: DEFAULT_PAUSE_REPORT_MAX_MS,
    });
    expect(reportingConfig({ startAfter: 30_000 })).toEqual(reportingConfig());
  });

  it("takes an override of any one value and keeps the rest", () => {
    const c = reportingConfig({ progressEvery: 10_000, markAttempts: 1 });
    expect(c.progressEvery).toBe(10_000);
    expect(c.markAttempts).toBe(1);
    expect(c.startAfter).toBe(30_000);
  });

  it("refuses a negative startAfter", () => {
    expect(() => reportingConfig({ startAfter: -1 })).toThrow(
      new RangeError("startAfter must not be negative"),
    );
    expect(() => reportingConfig({ startAfter: NaN })).toThrow(
      "startAfter must not be negative",
    );
  });

  it("refuses a progressEvery that is not positive", () => {
    for (const progressEvery of [0, -1, NaN]) {
      expect(() => reportingConfig({ progressEvery })).toThrow(
        new RangeError("progressEvery must be positive"),
      );
    }
  });

  it("refuses a playedThreshold outside (0, 1]", () => {
    for (const playedThreshold of [0, -0.1, 1.0001, 2, NaN]) {
      expect(() => reportingConfig({ playedThreshold })).toThrow(
        new RangeError("playedThreshold must be in (0, 1]"),
      );
    }
    // The edges that are in: just above 0, and exactly 1.
    expect(reportingConfig({ playedThreshold: 1 }).playedThreshold).toBe(1);
    expect(
      reportingConfig({ playedThreshold: Number.MIN_VALUE }).playedThreshold,
    ).toBe(Number.MIN_VALUE);
  });

  it("refuses a callTimeout that is not positive", () => {
    for (const callTimeout of [0, -1, NaN]) {
      expect(() => reportingConfig({ callTimeout })).toThrow(
        new RangeError("callTimeout must be positive"),
      );
    }
  });

  // A shorter dwell lets the server see Playing for the new item before the old item's last Stopped has drained.
  it("refuses a startAfter that is not longer than three call timeouts", () => {
    expect(DRAIN_CALLS).toBe(3);
    const callTimeout = 5_000;
    for (const startAfter of [0, 1, 3 * callTimeout - 1, 3 * callTimeout]) {
      expect(() => reportingConfig({ startAfter, callTimeout })).toThrow(
        new RangeError("startAfter must be longer than three call timeouts"),
      );
    }
    expect(
      reportingConfig({ startAfter: 3 * callTimeout + 1, callTimeout })
        .startAfter,
    ).toBe(15_001);
    // It moves with the timeout: the default dwell is too short for a ten second timeout.
    bad({ callTimeout: 10_000 });
    expect(reportingConfig({ callTimeout: 9_999 }).callTimeout).toBe(9_999);
  });

  it("refuses fewer than one user-data read, and fewer than one mark-played", () => {
    for (const userDataAttempts of [0, -1, NaN]) {
      expect(() => reportingConfig({ userDataAttempts })).toThrow(
        new RangeError("At least one user-data read must be tried"),
      );
    }
    for (const markAttempts of [0, -1, NaN]) {
      expect(() => reportingConfig({ markAttempts })).toThrow(
        new RangeError("At least one mark-played must be tried"),
      );
    }
    expect(reportingConfig({ userDataAttempts: 1 }).userDataAttempts).toBe(1);
    expect(reportingConfig({ markAttempts: 1 }).markAttempts).toBe(1);
  });

  it("refuses a negative pauseReportMax, and takes zero", () => {
    for (const pauseReportMax of [-1, NaN]) {
      expect(() => reportingConfig({ pauseReportMax })).toThrow(
        new RangeError("pauseReportMax must not be negative"),
      );
    }
    expect(reportingConfig({ pauseReportMax: 0 }).pauseReportMax).toBe(0);
  });
});
