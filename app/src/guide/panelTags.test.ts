// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { ItemDetails } from "@stationbreak/core";
import {
  audioLayoutOf,
  panelTagsOf,
  resolutionOf,
  tagText,
  tagsThatFit,
} from "./panelTags";

// The panel's tags (Fire PanelTagsTest at v1.0.0). Synthetic details.

const item = (over: Partial<ItemDetails> = {}): ItemDetails => ({
  overview: null,
  productionYear: null,
  genres: [],
  runtime: null,
  officialRating: null,
  criticRating: null,
  communityRating: null,
  media: null,
  logo: null,
  ...over,
});
const media = (
  videoWidth: number | null,
  videoHeight: number | null,
  audioChannels: number | null = null,
  hasSubtitles = false,
) => ({ videoWidth, videoHeight, audioChannels, hasSubtitles });

describe("resolutionOf", () => {
  it("is by either side, so a letterboxed wide film keeps its class", () => {
    expect(resolutionOf(media(1920, 800))).toBe("HD");
    expect(resolutionOf(media(3840, 1600))).toBe("4K");
    expect(resolutionOf(media(1280, 720))).toBe("HD");
    expect(resolutionOf(media(720, 480))).toBe("SD");
    expect(resolutionOf(media(null, 2160))).toBe("4K");
  });
  it("is none when the server gave no size", () => {
    expect(resolutionOf(media(null, null))).toBeNull();
  });
});

describe("audioLayoutOf", () => {
  it("names mono, stereo, 5.1 and 7.1, and no other count", () => {
    expect([1, 2, 6, 8].map(audioLayoutOf)).toEqual([
      "Mono",
      "Stereo",
      "5.1",
      "7.1",
    ]);
    expect([0, 3, 4, 5, 7, 10].map(audioLayoutOf)).toEqual([
      null,
      null,
      null,
      null,
      null,
      null,
    ]);
  });
});

describe("panelTagsOf", () => {
  it("is in the order rating, picture, sound, CC, critics, audience", () => {
    const tags = panelTagsOf(
      item({
        officialRating: "PG-13",
        criticRating: 68,
        communityRating: 7.84,
        media: media(1920, 1080, 6, true),
      }),
    );
    expect(tags.map(tagText)).toEqual([
      "PG-13",
      "HD",
      "5.1",
      "CC",
      "Critics 68%",
      "Audience 7.8",
    ]);
    expect(tags[4]).toEqual({ kind: "score", label: "Critics", value: "68%" });
  });

  it("leaves out what is not known, and an item with no facts has no tags", () => {
    expect(panelTagsOf(item())).toEqual([]);
    expect(panelTagsOf(item({ media: media(null, null, 3, false) }))).toEqual(
      [],
    );
    expect(panelTagsOf(item({ communityRating: 0 })).map(tagText)).toEqual([
      "Audience 0.0",
    ]);
  });
});

describe("tagsThatFit", () => {
  it("keeps tags in order while they fit, the first that does not and all after it out", () => {
    expect(tagsThatFit([50, 50, 50], 10, 170)).toBe(3);
    expect(tagsThatFit([50, 50, 50], 10, 169)).toBe(2);
    expect(tagsThatFit([50, 200, 20], 10, 150)).toBe(1);
    expect(tagsThatFit([50], 10, 10)).toBe(0);
    expect(tagsThatFit([], 10, 100)).toBe(0);
  });
});
