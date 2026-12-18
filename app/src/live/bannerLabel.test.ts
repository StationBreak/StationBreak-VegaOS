import {
  LABEL_WORDS,
  UP_NEXT_WINDOW,
  labelAtPicture,
  nextParts,
  nextProgram,
  nextSpoken,
  showsProgress,
} from "./bannerLabel";
import { formatClock } from "../guide/guideDetails";
import type { OnAir } from "./onAir";

const program = (id: string, start: number): OnAir => ({
  kind: "program",
  channel: 1,
  channelId: "ch",
  name: "One",
  itemId: id,
  blockStartMs: start,
  blockEndMs: start + 10,
  offsetMs: 0,
});
const slate = (start: number): OnAir => ({
  kind: "slate",
  channel: 1,
  channelId: "ch",
  name: "One",
  blockStartMs: start,
  blockEndMs: start + 10,
});
const offAir: OnAir = {
  kind: "offAir",
  channel: 1,
  channelId: "ch",
  name: "One",
  reason: "dayOver",
};
const chain = (blocks: OnAir[]) => (air: OnAir) =>
  blocks[blocks.indexOf(air) + 1] ?? null;

describe("the banner's labels are Fire's words (strings.xml live_label_*, v1.0.0)", () => {
  it("names the seven states, the stand-in's as Programme change and a switch's by what it switches", () => {
    expect(LABEL_WORDS).toEqual({
      tuningIn: "Tuning in",
      now: "Now",
      upNext: "Up next",
      fillingIn: "Programme change",
      switchingAudio: "Switching audio",
      switchingSubtitles: "Switching subtitles",
      switchingVersion: "Switching version",
    });
  });

  it("Tuning in and a switch's Switching ... become Now once the picture plays; the others stay", () => {
    expect(labelAtPicture("tuningIn")).toBe("now");
    expect(labelAtPicture("switchingAudio")).toBe("now");
    expect(labelAtPicture("switchingSubtitles")).toBe("now");
    expect(labelAtPicture("switchingVersion")).toBe("now");
    expect(labelAtPicture("now")).toBe("now");
    expect(labelAtPicture("upNext")).toBe("upNext");
    expect(labelAtPicture("fillingIn")).toBe("fillingIn");
  });

  it("only a card for what comes next has no progress line", () => {
    expect(showsProgress("upNext")).toBe(false);
    for (const l of ["tuningIn", "now", "fillingIn", null] as const) {
      expect(showsProgress(l)).toBe(true);
    }
  });
});

describe("the program that follows (Fire firstProgramBefore and upNextBlock)", () => {
  const all = () => true;

  it("is the next block when it is a program", () => {
    const [a, b] = [program("a", 0), program("b", 10)];
    expect(nextProgram(a, chain([a, b]), all)).toBe(b);
  });

  it("passes over a slate, and over a program the library no longer names", () => {
    const [a, s, gone, d] = [
      program("a", 0),
      slate(10),
      program("gone", 20),
      program("d", 30),
    ];
    expect(nextProgram(a, chain([a, s, gone, d]), (id) => id !== "gone")).toBe(
      d,
    );
  });

  it("starts from a slate for an Up next card", () => {
    const [s, b] = [slate(0), program("b", 10)];
    expect(nextProgram(s, chain([s, b]), all)).toBe(b);
  });

  it("is null at the end of what is built, off air, and past a day of blocks", () => {
    const a = program("a", 0);
    expect(nextProgram(a, () => null, all)).toBeNull();
    expect(nextProgram(a, () => offAir, all)).toBeNull();
    let n = 0;
    const slates = () => slate(10 * ++n);
    expect(nextProgram(a, slates, all)).toBeNull();
    expect(n).toBe(UP_NEXT_WINDOW);
  });

  it("does not loop on a block that does not advance", () => {
    const a = program("a", 0);
    expect(nextProgram(a, () => slate(0), all)).toBeNull();
  });
});

describe("the Next line is Fire's program_next: Up next: <title> at <time>", () => {
  const next = { title: "The Show", startMs: Date.UTC(2026, 0, 1, 20, 30) };

  it("splits so the title alone gives way, and reads whole for a screen reader", () => {
    const time = formatClock(next.startMs);
    expect(nextParts(next)).toEqual({
      lead: "Up next: ",
      title: "The Show",
      tail: ` at ${time}`,
    });
    expect(nextSpoken(next)).toBe(`Up next: The Show at ${time}`);
  });
});
