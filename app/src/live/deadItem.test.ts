import {
  afterDeadItem,
  driftAfterMoveOn,
  driftClears,
  nextFillIn,
  pieceFailed,
  startFillIn,
} from "./deadItem";
import type { StandInPiece } from "./standIns";

const MIN = 60_000;
const run = async (remaining: number, cancelled = false) => {
  const waits: number[] = [];
  const out = await afterDeadItem(
    remaining,
    async (ms) => void waits.push(ms),
    () => cancelled,
  );
  return { out, waits };
};

describe("afterDeadItem", () => {
  it("does nothing, and waits for nothing, when no time is left", async () => {
    expect(await run(0)).toEqual({ out: "none", waits: [] });
    expect(await run(-5)).toEqual({ out: "none", waits: [] });
  });
  it("holds the slate 3 s first, then moves on at 30 min or less", async () => {
    expect(await run(30 * MIN)).toEqual({ out: "moveOn", waits: [3000] });
    expect(await run(1)).toEqual({ out: "moveOn", waits: [3000] });
  });
  it("fills in above 30 min", async () => {
    expect(await run(30 * MIN + 1)).toEqual({ out: "fillIn", waits: [3000] });
  });
  it("is cancelled by a channel change during the hold", async () => {
    expect((await run(60 * MIN, true)).out).toBe("cancelled");
  });
});

describe("drift", () => {
  it("runs ahead by the rest of the block, never less than before", () => {
    expect(driftAfterMoveOn(0, 1000 + 20 * MIN, 1000)).toBe(20 * MIN);
    expect(driftAfterMoveOn(25 * MIN, 1000 + 20 * MIN, 1000)).toBe(25 * MIN);
  });
  it("clears when nothing is on, or at the built-until limit", () => {
    expect(driftClears(5, null, 100)).toBe(true);
    expect(driftClears(5, 99, 100)).toBe(false);
    expect(driftClears(5, 100, 100)).toBe(true);
    expect(driftClears(0, 100, 100)).toBe(false);
  });
});

const piece = (
  startMs: number,
  endMs: number,
  itemId: string,
): StandInPiece => ({
  startMs,
  endMs,
  itemId,
  info: {} as StandInPiece["info"],
  forBlockStartMs: 0,
});
const pieces = [piece(0, 100, "a"), piece(100, 250, "b")];

describe("fill-in", () => {
  it("joins the piece covering the time at its position", () => {
    const s = startFillIn("dead");
    expect(nextFillIn(s, pieces, 130, 250)).toEqual({
      kind: "play",
      piece: pieces[1],
      positionMs: 30,
    });
  });
  it("ends at the block end, and holds the ident when no piece covers", () => {
    const s = startFillIn("dead");
    expect(nextFillIn(s, pieces, 250, 250).kind).toBe("end");
    expect(nextFillIn(s, [pieces[0]], 130, 250).kind).toBe("ident");
  });
  it("a failure goes into exclude; two failures hold the ident", () => {
    const one = pieceFailed(startFillIn("dead"), "a");
    expect([...one.exclude]).toEqual(["dead", "a"]);
    expect(nextFillIn(one, pieces, 10, 250).kind).toBe("play");
    const two = pieceFailed(one, "b");
    expect(nextFillIn(two, pieces, 10, 250).kind).toBe("ident");
  });
});
