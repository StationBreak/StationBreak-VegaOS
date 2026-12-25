// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import type { ChannelDraft, ChannelPreview } from "@stationbreak/core";
import {
  footerText,
  previewText,
  usePreviewLine,
  type PreviewOf,
} from "./channelPreview";
import type { ChannelLibrary } from "./channelSources";

let mockAnswer: ChannelPreview;
const mockAsked = jest.fn();
jest.mock("@stationbreak/core", () => ({
  ...jest.requireActual("@stationbreak/core"),
  // eslint-disable-next-line require-yield
  previewSteps: function* (request: unknown) {
    mockAsked(request);
    return mockAnswer;
  },
}));

const item = (over: object) => ({
  id: "i",
  name: "A film",
  seriesName: null,
  season: null,
  episode: null,
  minutes: 90,
  ...over,
});

const ready = (next: object[]) =>
  ({
    kind: "ready",
    itemCount: 7,
    totalRuntimeMinutes: 100,
    next,
    skipped: [],
  }) as unknown as ChannelPreview;

describe("the words of a preview", () => {
  it("lists the next three, an episode by its show and number", () => {
    const show = item({
      seriesName: "A show",
      season: 2,
      episode: 3,
      minutes: 22,
    });
    expect(previewText(ready([show, item({}), item({}), item({})]))).toBe(
      "Up next: A show S2E3 (22 min) · A film (90 min) · A film (90 min)",
    );
  });

  it("counts what fits, and how long, when there is nothing to list", () => {
    expect(previewText(ready([]))).toBe("7 fit, 1 h 40 min of programmes");
  });

  it("puts the count over what is next under a step", () => {
    expect(footerText(ready([item({})]), false)).toBe(
      "7 fit, 1 h 40 min of programmes\nUp next: A film (90 min)",
    );
    expect(footerText({ kind: "nothingFits", skipped: [] }, false)).toBe(
      "0 fit so far\nNothing in your libraries fits this channel yet",
    );
    expect(footerText({ kind: "unavailable" }, true)).toBe(
      "Preview not available right now",
    );
  });

  it("names two of the picks a Tots channel leaves out, and no others' picks", () => {
    const skipped = [
      { label: "One", reason: "notMadeForKids" as const },
      { label: "Two", reason: "aboveKidsRating" as const },
      { label: "Three", reason: "notMadeForKids" as const },
    ];
    const none = { kind: "nothingFits" as const, skipped };
    expect(footerText(none, true)).toContain(
      "\nSkipped for Tots: One (Not made for kids), Two (Rated above the kids limit) and 1 more",
    );
    expect(footerText(none, false)).not.toContain("Skipped");
  });
});

describe("the sheet's preview line", () => {
  const draft = {
    name: "Mine",
    sources: [{ kind: "tag", key: "a", label: "a" }],
    leaveOut: [],
    filters: {},
    order: "shuffle",
    seriesCap: 3,
    filmCap: 1,
    tier: null,
    kept: [],
  } as unknown as ChannelDraft;
  const library = { snapshot: {} } as unknown as ChannelLibrary;
  const of = { lineup: () => ({}), editing: null } as unknown as PreviewOf;
  let line: string | null;
  function Probe(props: { draft: ChannelDraft }): null {
    line = usePreviewLine(props.draft, library, of);
    return null;
  }
  let tree: ReactTestRenderer;

  beforeEach(() => {
    jest.useFakeTimers();
    mockAsked.mockClear();
    mockAnswer = { kind: "nothingFits", skipped: [] };
  });
  afterEach(() => {
    act(() => tree.unmount());
    jest.useRealTimers();
  });
  const rest = () => act(async () => jest.advanceTimersByTimeAsync(400));

  it("says it is counting, then that nothing fits", async () => {
    act(() => {
      tree = create(<Probe draft={draft} />);
    });
    expect(line).toBe("Counting what fits…");
    await rest();
    expect(line).toBe("Nothing in your libraries fits this channel yet");
  });

  it("previews a copy against the channel it was copied from", async () => {
    const origin = { value: "starter" };
    function Copy(): null {
      line = usePreviewLine(draft, library, { ...of, origin } as PreviewOf);
      return null;
    }
    act(() => {
      tree = create(<Copy />);
    });
    await rest();
    expect(mockAsked).toHaveBeenCalledWith(
      expect.objectContaining({ origin, editing: null }),
    );
  });

  it("gives a step the footer, with the skipped picks for a Tots channel only", async () => {
    mockAnswer = {
      kind: "nothingFits",
      skipped: [{ label: "One", reason: "notMadeForKids" }],
    };
    function Step(props: { tier: ChannelDraft["tier"] }): null {
      line = usePreviewLine({ ...draft, tier: props.tier }, library, of, true);
      return null;
    }
    act(() => {
      tree = create(<Step tier="tots" />);
    });
    await rest();
    expect(line).toContain("0 fit so far");
    expect(line).toContain("Skipped for Tots: One");
    act(() => tree.update(<Step tier={null} />));
    await rest();
    expect(line).toContain("0 fit so far");
    expect(line).not.toContain("Skipped");
  });

  it("puts a Tots channel's skipped picks under the sheet's line", async () => {
    mockAnswer = {
      kind: "nothingFits",
      skipped: [{ label: "One", reason: "notMadeForKids" }],
    };
    act(() => {
      tree = create(<Probe draft={{ ...draft, tier: "tots" }} />);
    });
    await rest();
    expect(line).toBe(
      "Nothing in your libraries fits this channel yet\nSkipped for Tots: One (Not made for kids)",
    );
  });

  it("asks again for a new source, and not for a new name", async () => {
    act(() => {
      tree = create(<Probe draft={draft} />);
    });
    await rest();
    act(() => tree.update(<Probe draft={{ ...draft, name: "Other" }} />));
    await rest();
    expect(mockAsked).toHaveBeenCalledTimes(1);
    mockAnswer = ready([item({})]);
    act(() => tree.update(<Probe draft={{ ...draft, order: "inOrder" }} />));
    expect(line).toBe("Counting what fits…");
    await rest();
    expect(line).toBe("Up next: A film (90 min)");
  });

  it("says nothing fits with nothing to draw from, without reading", async () => {
    act(() => {
      tree = create(<Probe draft={{ ...draft, sources: [] }} />);
    });
    await rest();
    expect(line).toBe("Nothing in your libraries fits this channel yet");
    expect(mockAsked).not.toHaveBeenCalled();
  });
});
