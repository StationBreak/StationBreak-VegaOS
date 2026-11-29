import { ChannelHistory, recallTarget } from "./channelHistory";
import { dayOf, FULL } from "./liveFixtures";

describe("the channel before this one (Fire's Tuned.previous, kept for this run only)", () => {
  it("has none until the channel changes", () => {
    const history = new ChannelHistory();
    expect(history.previous).toBeNull();
    history.moveTo(3);
    expect(history.previous).toBeNull();
  });

  it("is the channel left behind, and moving to the same channel changes nothing", () => {
    const history = new ChannelHistory();
    history.moveTo(3);
    history.moveTo(7);
    expect(history.previous).toBe(3);
    history.moveTo(7);
    expect(history.previous).toBe(3);
  });

  it("toggles: going back makes the channel just left the previous one", () => {
    const history = new ChannelHistory();
    history.moveTo(3);
    history.moveTo(7);
    history.moveTo(3);
    expect(history.previous).toBe(7);
  });
});

describe("where Menu goes (Fire's previous(): nothing when it is gone or off air)", () => {
  const days = [dayOf(3, FULL), dayOf(7, FULL)];

  it("is the previous channel while it is in the lineup", () => {
    const history = new ChannelHistory();
    history.moveTo(3);
    history.moveTo(7);
    expect(recallTarget(history, days)).toBe(3);
  });

  it("is nothing without a previous channel", () => {
    expect(recallTarget(new ChannelHistory(), days)).toBeNull();
  });

  it("is nothing when the previous channel has left the lineup", () => {
    const history = new ChannelHistory();
    history.moveTo(5);
    history.moveTo(7);
    expect(recallTarget(history, days)).toBeNull();
  });
});
