import {
  buildGuideModel,
  type GuideCell,
  type ProgramInfo,
} from "./guideModel";
import {
  cellSpokenLabel,
  dayTimeText,
  detailsOf,
  metaLine,
  ENDED,
  slotOf,
  wordsOf,
  type PanelWording,
  episodeLine,
  formatClock,
  formatRange,
  keyOf,
  statusOf,
  upNextLine,
  spokenDetails,
  type CellDetails,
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
// The details panel's time wording as the Fire writes it (94c4c413): `ProgramText.slotOn` (core/ui ProgramText.kt:64-101), `GuidePanel.kt`'s
// `LaterTimes` (a past programme has no status text, :384), `GuideText.kt` `cellTitle` ("Off the air until %1$s" and "Removed", strings
// `program_off_air_until`, `guide_unavailable`).
describe("slotOf (the Fire's ProgramText.slotOn)", () => {
  const at = (day: number, h: number, min: number) =>
    new Date(2026, 6, day, h, min).getTime();
  const today = at(6, 12, 0);

  it("writes the meridiem once when both ends are in the same half of the day, with an en dash", () => {
    expect(slotOf(at(6, 20, 0), at(6, 20, 30), today)).toBe("8:00 – 8:30 PM");
    expect(slotOf(at(6, 9, 0), at(6, 9, 30), today)).toBe("9:00 – 9:30 AM");
  });

  it("writes both when the slot crosses noon, and reads 12 at midnight", () => {
    expect(slotOf(at(6, 11, 30), at(6, 12, 0), today)).toBe(
      "11:30 AM – 12:00 PM",
    );
    expect(slotOf(at(6, 23, 30), at(7, 0, 0), today)).toBe(
      "11:30 PM – 12:00 AM",
    );
  });

  it("puts the weekday in front when the programme starts on another day than today", () => {
    expect(slotOf(at(7, 1, 0), at(7, 1, 30), today)).toBe("Tue 1:00 – 1:30 AM");
    expect(slotOf(at(5, 20, 0), at(5, 20, 30), today)).toBe(
      "Sun 8:00 – 8:30 PM",
    );
  });
});

describe("slotOf: more edges", () => {
  const at = (day: number, h: number, min: number) =>
    new Date(2026, 6, day, h, min).getTime();
  const today = at(6, 12, 0);

  it("12:00 AM to 12:30 AM and 12:00 PM to 12:30 PM write the meridiem once", () => {
    expect(slotOf(at(6, 0, 0), at(6, 0, 30), today)).toBe("12:00 – 12:30 AM");
    expect(slotOf(at(6, 12, 0), at(6, 12, 30), today)).toBe("12:00 – 12:30 PM");
  });

  it("a zero-length slot, an end before the start and a slot of more than a day are written, never thrown", () => {
    expect(slotOf(at(6, 20, 0), at(6, 20, 0), today)).toBe("8:00 – 8:00 PM");
    expect(slotOf(at(6, 20, 30), at(6, 20, 0), today)).toBe("8:30 – 8:00 PM");
    expect(slotOf(at(6, 20, 0), at(7, 21, 0), today)).toBe("8:00 – 9:00 PM");
  });

  it("without a day to compare to there is no weekday (the Fire's banner slot, ProgramText.slot)", () => {
    expect(slotOf(at(7, 1, 0), at(7, 1, 30))).toBe("1:00 – 1:30 AM");
  });

  it("a day with a clock change reads the local hours as they are (a local-time pair across the usual change dates)", () => {
    for (const [month, day] of [
      [2, 8],
      [2, 29],
      [9, 25],
      [10, 1],
      [10, 4],
    ]) {
      const start = new Date(2026, month, day, 1, 30).getTime();
      const end = new Date(2026, month, day, 3, 30).getTime();
      expect(slotOf(start, end, start)).toBe("1:30 – 3:30 AM");
    }
  });
});

describe("the panel's wording, independence both ways", () => {
  const later = T0 + 40 * MIN;
  it("the slot off with Ended off: the old slot and no status", () => {
    const w: PanelWording = {
      slotLikeFire: false,
      noEndedStatus: true,
      removedWord: true,
      offTheAirWord: true,
    };
    const d = detailsOf(row, ep, later, false, w);
    expect(d.time).toBe(formatRange(ep.startMs, ep.endMs));
    expect(d.status).toBe("");
  });

  it("Ended kept with the slot on: the Fire's slot and Ended", () => {
    const w: PanelWording = {
      slotLikeFire: true,
      noEndedStatus: false,
      removedWord: true,
      offTheAirWord: true,
    };
    const d = detailsOf(row, ep, later, false, w);
    expect(d.time).toBe(slotOf(ep.startMs, ep.endMs, later));
    expect(d.status).toBe(ENDED);
  });
});

describe("wordsOf: the one source of the slate and removed words", () => {
  it("is the Fire's words, and the earlier ones per switch", () => {
    const all = {
      slotLikeFire: true,
      noEndedStatus: true,
      removedWord: true,
      offTheAirWord: true,
    };
    expect(wordsOf(all)).toEqual({ offAir: "Off the air", removed: "Removed" });
    expect(
      wordsOf({ ...all, removedWord: false, offTheAirWord: false }),
    ).toEqual({ offAir: "Off air", removed: "Unavailable" });
  });
});

describe("the panel's wording, each with its switch", () => {
  const OLD: PanelWording = {
    slotLikeFire: false,
    noEndedStatus: false,
    removedWord: false,
    offTheAirWord: false,
  };

  it("a programme's time line is the Fire's slot", () => {
    const d = detailsOf(row, ep, now);
    expect(d.time).toBe(slotOf(ep.startMs, ep.endMs, now));
    expect(detailsOf(row, ep, now, false, OLD).time).toBe(
      formatRange(ep.startMs, ep.endMs),
    );
  });

  it("a past programme has no status text (Fire shows none), with the switch off it says Ended", () => {
    const later = T0 + 40 * MIN; // ep (0-30) is over, movie (30-90) is on
    expect(detailsOf(row, ep, later).status).toBe("");
    expect(detailsOf(row, ep, later).onAir).toBe(false);
    expect(detailsOf(row, ep, later, false, OLD).status).toBe("Ended");
    // The others keep their words.
    expect(detailsOf(row, movie, later).status).toBe("Now");
    expect(detailsOf(row, movie, now).status).toBe("Starts in 20 min");
  });

  it("a slate says Off the air until, as the Fire does; the switch off says Off air until", () => {
    const at = formatClock(slate.endMs);
    expect(detailsOf(row, slate, now).title).toBe(`Off the air until ${at}`);
    expect(detailsOf(row, slate, now, false, OLD).title).toBe(
      `Off air until ${at}`,
    );
  });

  it("a programme that left the library says Removed, as the Fire does; the switch off says Unavailable", () => {
    expect(detailsOf(row, gone, now).title).toBe("Removed");
    expect(detailsOf(row, gone, now, false, OLD).title).toBe("Unavailable");
  });

  it("each switch is its own: turning one off leaves the others on", () => {
    const some = { ...OLD, removedWord: true };
    expect(detailsOf(row, gone, now, false, some).title).toBe("Removed");
    expect(detailsOf(row, slate, now, false, some).title).toBe(
      `Off air until ${formatClock(slate.endMs)}`,
    );
  });
});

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
      channel: "7 · Channel 7",
      status: "Now",
      onAir: true,
      meta: "2001 · 30 min",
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
    expect(detailsOf(row, ep, now).channel).toBe("7 · Channel 7");
    expect(detailsOf(row, ep, now, false).channel).toBe("7 · Channel 7");
    expect(detailsOf(row, ep, now, true).channel).toBe(
      "7 · Channel 7 · Playing",
    );
  });

  it("marks a slate and a break of the channel that is on too (the Fire's panel does for every kind of cell)", () => {
    expect(detailsOf(row, slate, now, true).channel).toBe(
      "7 · Channel 7 · Playing",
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
      `Off the air until ${formatClock(slate.endMs)}`,
    );
    expect(detailsOf(row, gone, now).title).toBe("Removed");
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

describe("the meta line (Fire metaLine) and the overview", () => {
  it("is the year, the runtime in whole minutes and the first two genres, ' · ' apart", () => {
    expect(metaLine(2001, 45 * 60_000, ["Drama", "Mystery", "Crime"])).toBe(
      "2001 · 45 min · Drama, Mystery",
    );
    expect(metaLine(null, 2 * 60 * 60_000, [])).toBe("2 h");
    expect(metaLine(1999, 65 * 60_000 + 59_000, ["  ", "Comedy"])).toBe(
      "1999 · 1 h 5 min · Comedy",
    );
  });

  it("leaves out what is missing: under a minute is no runtime, and nothing at all is null", () => {
    expect(metaLine(2010, 59_000, [])).toBe("2010");
    expect(metaLine(null, null, [])).toBeNull();
    expect(metaLine(null, 0, ["", " "])).toBeNull();
  });

  it("the panel shows what the server said once it has, over what the lineup held", () => {
    const item = {
      overview: "A synthetic story.",
      productionYear: 2005,
      genres: ["Drama"],
      runtime: 50n * 60_000n,
      officialRating: null,
      criticRating: null,
      communityRating: null,
      media: null,
      logo: null,
    };
    expect(detailsOf(row, ep, now)).toMatchObject({
      meta: "2001 · 30 min",
      overview: null,
    });
    expect(detailsOf(row, ep, now, false, undefined, item)).toMatchObject({
      meta: "2005 · 50 min · Drama",
      overview: "A synthetic story.",
    });
    // A server with no year or runtime leaves the lineup's.
    expect(
      detailsOf(row, ep, now, false, undefined, {
        overview: null,
        productionYear: null,
        genres: [],
        runtime: null,
        officialRating: null,
        criticRating: null,
        communityRating: null,
        media: null,
        logo: null,
      }),
    ).toMatchObject({ meta: "2001 · 30 min", overview: null });
  });
});

describe("cellSpokenLabel (Fire `cellDescription`, GuideCells.kt)", () => {
  // Wall-clock times in the device's zone.
  const at = (h: number, min = 0, day = 11) =>
    new Date(2026, 10, day, h, min).getTime();
  const cell = (
    startMs: number,
    endMs: number,
    more: Partial<GuideCell> = {},
  ): GuideCell => ({
    startMs,
    endMs,
    clippedStart: false,
    clippedEnd: false,
    kind: "programme",
    title: "Title",
    info: null,
    itemId: "a",
    ...more,
  });

  it("says on now, across noon", () => {
    const c = cell(at(11, 30), at(12));
    expect(cellSpokenLabel(c, at(11, 30), false)).toBe(
      "Title, 11:30 AM \u2013 12:00 PM, on now",
    );
    // Over at its end.
    expect(cellSpokenLabel(c, at(12), false)).toBe(
      "Title, 11:30 AM \u2013 12:00 PM",
    );
  });

  it("says playing only on the playing channel's programme on now, across midnight", () => {
    const c = cell(at(23, 30), at(0, 30, 12));
    expect(cellSpokenLabel(c, at(0, 0, 12), true)).toBe(
      "Title, 11:30 PM \u2013 12:30 AM, on now, playing",
    );
    expect(cellSpokenLabel(c, at(23), true)).toBe(
      "Title, 11:30 PM \u2013 12:30 AM",
    );
  });

  it("names the half of the day once for a future cell, with no weekday", () => {
    expect(
      cellSpokenLabel(cell(at(0, 0, 12), at(0, 30, 12)), at(20), false),
    ).toBe("Title, 12:00 \u2013 12:30 AM");
    expect(cellSpokenLabel(cell(at(12), at(12, 30)), at(8), false)).toBe(
      "Title, 12:00 \u2013 12:30 PM",
    );
  });

  it("says a slate's plate, on now too", () => {
    const c = cell(at(23, 30), at(0, 0, 12), { kind: "slate", title: null });
    expect(cellSpokenLabel(c, at(23, 45), true)).toBe(
      "OFF THE AIR, 11:30 PM \u2013 12:00 AM, on now, playing",
    );
  });

  it("says a break's panel title and what is up next, not the plate", () => {
    const c = cell(at(11, 50), at(12), {
      kind: "break",
      title: null,
      upNextMs: at(12),
      upNextTitle: "News",
    });
    expect(cellSpokenLabel(c, at(8), false)).toBe(
      "Station break \u00b7 Up next: News at 12:00 PM, 11:50 AM \u2013 12:00 PM",
    );
  });

  it("says a programme that left the library is removed", () => {
    const c = cell(at(8), at(8, 30), { kind: "unavailable", title: null });
    expect(cellSpokenLabel(c, at(9), false)).toBe(
      "Removed, 8:00 \u2013 8:30 AM",
    );
  });

  it("says on now for a station break that is on, and playing on the playing channel", () => {
    const c = cell(at(11, 50), at(12), {
      kind: "break",
      title: null,
      upNextMs: at(12),
      upNextTitle: "News",
    });
    const said =
      "Station break \u00b7 Up next: News at 12:00 PM, 11:50 AM \u2013 12:00 PM, on now";
    expect(cellSpokenLabel(c, at(11, 55), false)).toBe(said);
    expect(cellSpokenLabel(c, at(11, 55), true)).toBe(`${said}, playing`);
  });

  it("says only the time up next for a break with no title to follow", () => {
    const c = cell(at(11, 50), at(12), {
      kind: "break",
      title: null,
      upNextMs: at(12),
      upNextTitle: null,
    });
    expect(cellSpokenLabel(c, at(8), false)).toBe(
      "Station break \u00b7 Up next at 12:00 PM, 11:50 AM \u2013 12:00 PM",
    );
  });
});

describe("spokenDetails", () => {
  const details: CellDetails = {
    channel: "1 · One",
    title: "Show",
    episode: "S1 E2  ·  Pilot",
    time: "8:00 to 8:30",
    status: "Starts in 5 min",
    meta: null,
    overview: "What it is about",
    onAir: false,
  };

  it("says the episode, and neither Now, the minutes nor the overview for a later programme", () => {
    expect(spokenDetails(details)).toBe(
      "1 · One, Show, S1 E2  ·  Pilot, 8:00 to 8:30",
    );
  });

  it("says Now for a programme on air", () => {
    expect(spokenDetails({ ...details, onAir: true, episode: null })).toBe(
      "1 · One, Show, Now, 8:00 to 8:30",
    );
  });
});
