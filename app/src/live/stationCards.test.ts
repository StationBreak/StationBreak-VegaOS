import { formatClock } from "../guide/guideDetails";
import {
  NO_CHANNELS_SPEC,
  NO_LIBRARIES_SPEC,
  offAirSpec,
  STARTING_SPEC,
  TROUBLE_SPEC,
  tuningSpec,
} from "./stationCards";

// The Fire's `StanSpecs.kt` (v1.0.0) and its feature/live strings: which words each card carries.
describe("station cards", () => {
  it("each card names the Fire's scene it plays", () => {
    expect(tuningSpec(1, null).scene).toBe("standby");
    expect(STARTING_SPEC.scene).toBe("standby");
    expect(NO_CHANNELS_SPEC.scene).toBe("noSignal");
    expect(TROUBLE_SPEC.scene).toBe("trouble");
    expect(offAirSpec(null).scene).toBe("offAir");
  });

  it("the stand-by card names the channel and, when known, the programme", () => {
    expect(tuningSpec(7, "The Show")).toMatchObject({
      headline: ["PLEASE", "STAND BY"],
      status: "TUNING CHANNEL 7",
      detail: "The Show",
      spoken: null,
    });
    expect(tuningSpec(7, null).detail).toBeNull();
    expect(tuningSpec(7, "  ").detail).toBeNull();
  });

  it("before any channel is chosen it says it is warming up, and speaks", () => {
    expect(STARTING_SPEC.status).toBe("WARMING UP");
    expect(STARTING_SPEC.spoken).toBe("Please stand by. Warming up.");
  });

  it("the ident says when the channel returns, in capitals, and speaks it plainly", () => {
    const startMs = new Date(2026, 0, 5, 20, 0).getTime();
    const spec = offAirSpec({ channelName: "Kids 3", startMs });
    expect(spec.headline).toEqual(["GONE TO BED"]);
    expect(spec.status).toBe("OFF THE AIR");
    expect(spec.detail).toBe(`KIDS 3 RETURNS AT ${formatClock(startMs)}`);
    expect(spec.spoken).toBe(
      `Off the air. Kids 3 returns at ${formatClock(startMs)}.`,
    );
    expect(spec.spokenUnderBanner).toBe("Off the air.");
  });

  it("the ident has the status alone when no programme is known to follow", () => {
    expect(offAirSpec(null)).toMatchObject({
      detail: null,
      spoken: "Off the air.",
    });
  });

  it("no channels is the Fire's NoChannels card", () => {
    expect(NO_CHANNELS_SPEC).toMatchObject({
      headline: ["NOTHING ON", "THE AIR"],
      status: "NO CHANNELS YET",
      detail: "BACK, THEN MENU › CHANNELS",
    });
  });

  it("no libraries is the Fire's NoLibraries card", () => {
    expect(NO_LIBRARIES_SPEC).toMatchObject({
      scene: "noSignal",
      headline: ["NOTHING ON", "THE SHELF"],
      status: "NO LIBRARIES",
      detail: "BACK, THEN MENU › SETTINGS › LIBRARIES",
      spoken:
        "No libraries available. Press Back for the guide, then Menu, then Settings, then Libraries.",
    });
  });

  it("the difficulties card speaks its promise only when no banner says what is next", () => {
    expect(TROUBLE_SPEC.spoken).toBe(
      "Technical difficulties. Playing something else shortly.",
    );
    expect(TROUBLE_SPEC.spokenUnderBanner).toBe("Technical difficulties.");
  });
});
