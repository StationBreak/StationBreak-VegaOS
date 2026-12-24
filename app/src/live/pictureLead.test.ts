// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { pictureLeadOf } from "./pictureLead";

const said = (label: "upNext" | "fillingIn" | "switchingAudio" | null) => ({
  channel: 2,
  label,
  title: "A Show",
});
const base = {
  channel: 2,
  card: null,
  onItsWay: null,
  playing: undefined,
} as const;

it("a card says what is up next, else the channel alone", () => {
  expect(
    pictureLeadOf({ ...base, kind: "card", card: said("upNext") }),
  ).toEqual({ label: "upNext", title: "A Show" });
  expect(pictureLeadOf({ ...base, kind: "card", card: said(null) })).toEqual({
    label: "now",
    title: null,
  });
  expect(pictureLeadOf({ ...base, kind: "card" })).toEqual({
    label: "now",
    title: null,
  });
});

it("a stand-in or a switch on its way says its banner's words", () => {
  for (const label of ["fillingIn", "switchingAudio"] as const) {
    expect(
      pictureLeadOf({ ...base, kind: "loading", onItsWay: said(label) }),
    ).toEqual({ label, title: "A Show" });
  }
});

it("a picture, or a load with no banner of its own, says what plays", () => {
  for (const kind of ["playing", "loading"] as const) {
    expect(pictureLeadOf({ ...base, kind, playing: "On Now" })).toEqual({
      label: "now",
      title: "On Now",
    });
    expect(pictureLeadOf({ ...base, kind })).toBeUndefined();
  }
  // Another channel's banner is not this one's.
  expect(
    pictureLeadOf({
      ...base,
      channel: 3,
      kind: "loading",
      onItsWay: said("fillingIn"),
    }),
  ).toBeUndefined();
});
