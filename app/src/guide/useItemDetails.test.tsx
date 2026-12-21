// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import React from "react";
import { act, create } from "react-test-renderer";
import type { ItemDetails } from "@stationbreak/core";
import {
  DETAILS_CACHE_CAP,
  DETAILS_DWELL_MS,
  useItemDetails,
  type LoadDetails,
} from "./useItemDetails";

// The details of the programme the focus rests on (Fire `restOn`): asked for after the dwell, kept, dropped on a move. Synthetic details.

const detail = (n: string): ItemDetails => ({
  overview: `About ${n}`,
  productionYear: 2000,
  genres: [],
  runtime: null,
  officialRating: null,
  criticRating: null,
  communityRating: null,
  media: null,
  logo: null,
});

let seen: ItemDetails | null = null;
function Probe(props: { id: string | null; load: LoadDetails | undefined }) {
  seen = useItemDetails(props.id, props.load);
  return null;
}
const mount = (id: string | null, load: LoadDetails | undefined) => {
  let tree!: ReturnType<typeof create>;
  act(() => {
    tree = create(<Probe id={id} load={load} />);
  });
  return {
    tree,
    move: (next: string | null) =>
      act(() => tree.update(<Probe id={next} load={load} />)),
  };
};
const wait = (ms: number) =>
  act(async () => {
    jest.advanceTimersByTime(ms);
    await Promise.resolve();
  });

beforeEach(() => {
  jest.useFakeTimers();
  seen = null;
});
afterEach(() => jest.useRealTimers());

describe("useItemDetails", () => {
  it("asks only after the focus has rested, and shows what comes", async () => {
    const load = jest.fn((id: string) => Promise.resolve(detail(id)));
    mount("a", load);
    await wait(DETAILS_DWELL_MS - 1);
    expect(load).not.toHaveBeenCalled();
    expect(seen).toBeNull();
    await wait(1);
    expect(load).toHaveBeenCalledWith("a");
    expect(seen?.overview).toBe("About a");
  });

  it("a move on before the dwell asks nothing for the one it left", async () => {
    const load = jest.fn((id: string) => Promise.resolve(detail(id)));
    const { move } = mount("a", load);
    await wait(100);
    move("b");
    await wait(DETAILS_DWELL_MS);
    expect(load.mock.calls).toEqual([["b"]]);
    expect(seen?.overview).toBe("About b");
  });

  it("an answer for the one left is not shown on the new one, but is kept for coming back", async () => {
    let answer!: (d: ItemDetails | null) => void;
    const load = jest.fn((id: string) =>
      id === "a"
        ? new Promise<ItemDetails | null>((r) => (answer = r))
        : new Promise<ItemDetails | null>(() => undefined),
    );
    const { move } = mount("a", load);
    await wait(DETAILS_DWELL_MS);
    move("b");
    await act(async () => answer(detail("a")));
    expect(seen).toBeNull();
    move("a");
    expect(seen?.overview).toBe("About a");
    await wait(DETAILS_DWELL_MS);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("a programme seen before is shown at once, with no new ask", async () => {
    const load = jest.fn((id: string) => Promise.resolve(detail(id)));
    const { move } = mount("a", load);
    await wait(DETAILS_DWELL_MS);
    move("b");
    await wait(DETAILS_DWELL_MS);
    move("a");
    expect(seen?.overview).toBe("About a");
    await wait(DETAILS_DWELL_MS);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("keeps the last hundred and forgets the oldest", async () => {
    const load = jest.fn((id: string) => Promise.resolve(detail(id)));
    const { move } = mount("0", load);
    await wait(DETAILS_DWELL_MS);
    for (let i = 1; i <= DETAILS_CACHE_CAP; i++) {
      move(String(i));
      await wait(DETAILS_DWELL_MS);
    }
    move("0");
    expect(seen).toBeNull();
    move(String(DETAILS_CACHE_CAP));
    expect(seen?.overview).toBe(`About ${DETAILS_CACHE_CAP}`);
  });

  it("gives nothing with no id (a slate), no way to ask, or an answer of none", async () => {
    const load = jest.fn(() => Promise.resolve(null));
    mount(null, load);
    mount("a", undefined);
    mount("a", load);
    await wait(DETAILS_DWELL_MS * 2);
    expect(load).toHaveBeenCalledTimes(1);
    expect(seen).toBeNull();
  });

  it("a failed ask leaves the panel as it was", async () => {
    const load = jest.fn(() => Promise.reject(new Error("synthetic")));
    mount("a", load as unknown as LoadDetails);
    await wait(DETAILS_DWELL_MS);
    expect(seen).toBeNull();
  });
});
