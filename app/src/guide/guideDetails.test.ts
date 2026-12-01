import {
  buildGuideModel,
  type GuideCell,
  type ProgramInfo,
} from "./guideModel";
import {
  dayTimeText,
  detailsOf,
  episodeLine,
  formatClock,
  keyOf,
  statusOf,
  upNextLine,
} from "./guideDetails";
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

// The guide's clock, as the Fire writes it (ProgramText.dayTime: the weekday and the wall-clock time, upper-cased: "MON 8:12 PM").
describe("dayTimeText", () => {
  it("is the weekday and the time, in capitals", () => {
    // 6 July 2026 is a Monday.
    expect(dayTimeText(new Date(2026, 6, 6, 20, 12).getTime())).toBe(
      "MON 8:12 PM",
    );
    expect(dayTimeText(new Date(2026, 6, 7, 9, 5).getTime())).toBe(
      "TUE 9:05 AM",
    );
  });

  it("is cut to the minute: the seconds never show", () => {
    expect(dayTimeText(new Date(2026, 6, 6, 20, 12, 59, 999).getTime())).toBe(
      "MON 8:12 PM",
    );
  });

  it("reads 12 at noon and midnight, and crosses the day at midnight", () => {
    expect(dayTimeText(new Date(2026, 6, 6, 0, 0).getTime())).toBe(
      "MON 12:00 AM",
    );
    expect(dayTimeText(new Date(2026, 6, 6, 12, 30).getTime())).toBe(
      "MON 12:30 PM",
    );
    expect(dayTimeText(new Date(2026, 6, 5, 23, 59, 59).getTime())).toBe(
      "SUN 11:59 PM",
    );
  });
});

describe("detailsOf", () => {
  it("shows an episode's series, number, own title, channel and Now", () => {
    expect(detailsOf(row, ep, now)).toMatchObject({
      title: "Series ep1",
      episode: "S1 E2 · Title ep1",
      channel: "7  Channel 7",
      status: "Now",
      onAir: true,
      meta: "2001  ·  30 min",
    });
  });

  // One episode line for the guide panel and the live banner, as the Fire has (ProgramText.episodeLine, used by GuideText.episodeLine and
  // BannerText.episodeLine): the numbers that are known, then the title; none for a movie or an episode with no known series.
  describe("the episode line is the one the banner shows (the Fire's ProgramText.episodeLine)", () => {
    const info = (over: Partial<ProgramInfo>): ProgramInfo => ({
      title: "Pilot",
      seriesName: "The Show",
      kind: "Episode",
      seasonNumber: 2,
      episodeNumber: 5,
      productionYear: null,
      runtimeMs: null,
      ...over,
    });
    const panel = (i: ProgramInfo): string | null => {
      const cell = {
        ...ep,
        info: i,
        title:
          i.kind === "Episode" && i.seriesName !== null
            ? i.seriesName
            : i.title,
      } as GuideCell;
      return detailsOf(row, cell, now).episode;
    };

    it.each([
      ["both numbers", {}, "S2 E5 · Pilot"],
      ["the season alone", { episodeNumber: null }, "S2 · Pilot"],
      ["the episode alone", { seasonNumber: null }, "E5 · Pilot"],
      ["no numbers", { seasonNumber: null, episodeNumber: null }, "Pilot"],
      ["a movie", { kind: "Movie" }, null],
      ["an episode with no known series", { seriesName: null }, null],
    ] as const)("%s", (_name, over, expected) => {
      const i = info(over as Partial<ProgramInfo>);
      expect(episodeLine(i)).toBe(expected);
      expect(panel(i)).toBe(expected);
    });

    it("never prints an undefined number", () => {
      const i = info({
        seasonNumber: undefined as unknown as null,
        episodeNumber: undefined as unknown as null,
      });
      expect(episodeLine(i)).toBe("Pilot");
    });
  });

  // The Fire's panel line for the channel live TV is on: "3 · Name · Playing" (`GuideText.channelLine`, GuidePanel.kt:103-104,206-211).
  it("adds Playing to the channel line of the channel that is on, and only then", () => {
    expect(detailsOf(row, ep, now).channel).toBe("7  Channel 7");
    expect(detailsOf(row, ep, now, false).channel).toBe("7  Channel 7");
    expect(detailsOf(row, ep, now, true).channel).toBe(
      "7  Channel 7 · Playing",
    );
  });

  it("marks a slate and a break of the channel that is on too (the Fire's panel does for every kind of cell)", () => {
    expect(detailsOf(row, slate, now, true).channel).toBe(
      "7  Channel 7 · Playing",
    );
  });

  it("shows a movie with no episode line and a start countdown", () => {
    expect(detailsOf(row, movie, now)).toMatchObject({
      title: "Title a",
      episode: null,
      status: "Starts in 20 min",
      onAir: false,
    });
  });

  it("titles a station break and says what is up next on its meta line", () => {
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
    const details = detailsOf(b, pause, now);
    expect(details.title).toBe("Station break");
    expect(details.meta).toBe(
      `Up next: Title b at ${formatClock(T0 + 32 * MIN)}`,
    );
  });

  it("says only the time when what follows a break has no title, or nothing does", () => {
    const b = buildGuideModel(
      inputOf([
        dayOf(7, [
          [0, 30, "a"],
          [30, 32, BREAK_SPEC],
          [32, 34, BREAK_SPEC],
          [34, 60, "gone"],
          [60, 62, BREAK_SPEC],
          [62, 90, null],
        ]),
      ]),
    ).rows[0];
    const [, first, second, , beforeSlate] = b.cells;
    // Past the breaks that follow: both breaks are up next at the unavailable programme's start, with no title.
    expect(upNextLine(first)).toBe(`Up next at ${formatClock(T0 + 34 * MIN)}`);
    expect(upNextLine(second)).toBe(`Up next at ${formatClock(T0 + 34 * MIN)}`);
    // A slate follows: the time is the break's own end.
    expect(upNextLine(beforeSlate)).toBe(
      `Up next at ${formatClock(T0 + 62 * MIN)}`,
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
  it("maps the D-pad, select, back and menu, and ignores the rest", () => {
    expect(keyOf("up")).toBe("up");
    expect(keyOf("select")).toBe("select");
    expect(keyOf("back")).toBe("back");
    expect(keyOf("playpause")).toBeNull();
    expect(keyOf("menu")).toBe("menu");
  });
});
