// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { buildGuideModel } from "./guideModel";
import { pictureLabelOf } from "./pictureLabel";
import { dayOf, inputOf, MIN, T0 } from "./testFixtures";

describe("the label on the guide's picture", () => {
  const model = buildGuideModel(
    inputOf([
      dayOf(1, [
        [-10, 30, "a"],
        [20, 60, "b"],
      ]),
    ]),
  );

  it("names the channel and says Now playing with the title of what is on", () => {
    const label = pictureLabelOf(
      model,
      model.rows[0].channelNumber,
      T0 + 5 * MIN,
    );
    expect(label).toMatchObject({
      number: model.rows[0].channelNumber,
      lead: "Now playing",
      title: model.rows[0].cells[0].title,
    });
  });

  it("follows the clock into the next programme", () => {
    const label = pictureLabelOf(
      model,
      model.rows[0].channelNumber,
      T0 + 30 * MIN,
    );
    expect(label?.title).toBe(model.rows[0].cells[1].title);
  });

  it("reads the channel's name alone, with no lead, when nothing is on", () => {
    const label = pictureLabelOf(
      model,
      model.rows[0].channelNumber,
      T0 + 200 * MIN,
    );
    expect(label).toMatchObject({ lead: null, title: null });
    expect(label?.channelName).toBe(model.rows[0].channelName);
  });

  it("is null when no channel is named or the guide has no such row", () => {
    expect(pictureLabelOf(model, null, T0)).toBeNull();
    expect(pictureLabelOf(model, 9999, T0)).toBeNull();
  });

  it("says the live screen's lead and title in place of the row's", () => {
    const number = model.rows[0].channelNumber;
    expect(
      pictureLabelOf(model, number, T0, { label: "upNext", title: "Later" }),
    ).toMatchObject({ number, lead: "Up next", title: "Later" });
    expect(
      pictureLabelOf(model, number, T0, { label: "tuningIn", title: " " }),
    ).toMatchObject({ lead: null, title: null });
    expect(
      pictureLabelOf(model, number, T0, { label: "now", title: "Stand-in" }),
    ).toMatchObject({ lead: "Now playing", title: "Stand-in" });
  });
});
