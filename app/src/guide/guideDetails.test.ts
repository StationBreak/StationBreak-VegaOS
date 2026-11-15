import { buildGuideModel } from "./guideModel";
import { detailsOf, formatClock, keyOf, statusOf } from "./guideDetails";
import { BREAK_SPEC, dayOf, inputOf, MIN, T0 } from "./testFixtures";

const m = buildGuideModel(
  inputOf([
    dayOf(7, [
      [0, 30, "ep1"],
      [30, 90, "a"],
      [90, 120, null],
      [120, 150, "gone"],
    ]),
  ]),
);
const [ep, movie, slate, gone] = m.rows[0].cells;
const row = m.rows[0];
const now = T0 + 10 * MIN;

describe("detailsOf", () => {
  it("shows an episode's series, number, own title, channel and Now", () => {
    expect(detailsOf(row, ep, now)).toMatchObject({
      title: "Series ep1",
      episode: "S1 E2  ·  Title ep1",
      channel: "7  Channel 7",
      status: "Now",
      onAir: true,
      meta: "2001  ·  30 min",
    });
  });

  it("shows a movie with no episode line and a start countdown", () => {
    expect(detailsOf(row, movie, now)).toMatchObject({
      title: "Title a",
      episode: null,
      status: "Starts in 20 min",
      onAir: false,
    });
  });

  it("labels a station break with when the next programme is up", () => {
    const b = buildGuideModel(
      inputOf([
        dayOf(7, [
          [0, 30, "a"],
          [30, 32, BREAK_SPEC],
          [32, 60, "b"],
        ]),
      ]),
    ).rows[0];
    const pause = b.cells[1];
    expect(detailsOf(b, pause, now).title).toBe(
      `Station break · Up next at ${formatClock(pause.endMs)}`,
    );
  });

  it("labels a slate by when it ends and an unavailable cell plainly", () => {
    expect(detailsOf(row, slate, now).title).toBe(
      `Off air until ${formatClock(slate.endMs)}`,
    );
    expect(detailsOf(row, gone, now).title).toBe("Unavailable");
  });

  it("counts hours and says Ended", () => {
    expect(statusOf(movie, T0 - 40 * MIN)).toBe("Starts in 1 h 10 min");
    expect(statusOf(ep, T0 + 31 * MIN)).toBe("Ended");
  });
});

describe("formatClock", () => {
  it("uses a 12-hour clock with 12 for midnight and noon", () => {
    expect(formatClock(new Date(2026, 0, 1, 0, 5).getTime())).toBe("12:05 AM");
    expect(formatClock(new Date(2026, 0, 1, 12, 30).getTime())).toBe(
      "12:30 PM",
    );
    expect(formatClock(new Date(2026, 0, 1, 21, 0).getTime())).toBe("9:00 PM");
  });
});

describe("keyOf", () => {
  it("maps the D-pad, select and back, and ignores the rest", () => {
    expect(keyOf("up")).toBe("up");
    expect(keyOf("select")).toBe("select");
    expect(keyOf("back")).toBe("back");
    expect(keyOf("playpause")).toBeNull();
    expect(keyOf("menu")).toBeNull();
  });
});
