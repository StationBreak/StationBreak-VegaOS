import { focusSpeech, panelLabels, panelTitle } from "./channelsSpeech";
import type { ChannelRow, ChannelsScreen } from "./channelsModel";

const row: ChannelRow = {
  id: "a",
  number: 101,
  name: "Synthetic",
  group: "on",
  kid: false,
  labels: "(Custom)",
  optIn: false,
  starter: false,
  custom: true,
  reason: null,
  shelfReason: null,
  hasOverride: false,
  markKey: null,
  gettingReady: false,
  startsAtMs: null,
  leavesAtMs: null,
};

function screen(over: Partial<ChannelsScreen> = {}): ChannelsScreen {
  return {
    rows: [row],
    rowIndex: new Map([["a", 0]]),
    focus: "a",
    household: true,
    panel: null,
    about: null,
    choice: 0,
    picker: null,
    confirmingReset: false,
    readOnly: false,
    canCopy: false,
    ...over,
  } as unknown as ChannelsScreen;
}

const said = (over?: Partial<ChannelsScreen>): string =>
  focusSpeech(screen(over), 0);

describe("focusSpeech (Fire ChannelsAnnounce)", () => {
  it("says a row's number, name, labels and reason", () => {
    expect(said()).toBe("101, Synthetic, (Custom)");
    expect(said({ rows: [{ ...row, gettingReady: true }] })).toBe(
      "101, Synthetic, (Custom), Getting ready",
    );
  });

  it("says when a row leaves", () => {
    const at = new Date(2026, 11, 22, 18).getTime();
    expect(said({ rows: [{ ...row, leavesAtMs: at }] })).toBe(
      "101, Synthetic, (Custom), Leaves at 6:00 PM",
    );
  });

  it("says the list's other lines, the switch with its state", () => {
    expect(said({ focus: "household" })).toMatch(
      /^Use my collections, Built-in .* tomorrow\., On$/,
    );
    expect(said({ focus: "new" })).toBe("New channel");
    expect(said({ focus: "reset" })).toBe("Reset channels");
  });

  it("says a panel's choice, with the question where it asks one", () => {
    expect(said({ panel: { kind: "actions", id: "a" } })).toBe("Watch");
    expect(said({ panel: { kind: "confirmOptIn", id: "a" } })).toMatch(
      /Synthetic.*\. Switch on$/,
    );
    expect(said({ confirmingReset: true, choice: 1 })).toMatch(
      /^Reset channels\? .*\. Cancel$/,
    );
  });

  it("shares the reset question and its labels with the drawn panel", () => {
    const asked = screen({ confirmingReset: true });
    expect(panelTitle(asked)).toMatch(/^Reset channels\? /);
    expect(panelLabels(asked)).toEqual(["Reset", "Cancel"]);
  });

  it("says the number picker's digit", () => {
    expect(
      said({
        panel: { kind: "number", id: "a" },
        picker: { digits: [1, 2, 3], at: 1 },
      }),
    ).toBe("Digit 2 of 3, 2");
  });
});
