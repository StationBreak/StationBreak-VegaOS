import { trackPickers } from "@stationbreak/core";
import {
  actionsOf,
  chipShown,
  chipSpoken,
  switchOf,
  chipsShown,
  focusedOf,
  itemsOf,
  moveFocus,
  movePicker,
  openPicker,
  pickedRow,
  rowViewOf,
  ACTION_WORDS,
  CHIP_NAMES,
  PICKER_ROWS,
  type PickerOpen,
  type RowState,
} from "./actionsRow";
import { playing, playingPlain } from "./trackPickerFixtures";

describe("the Select banner's buttons (Fire ActionsRow)", () => {
  it("shows Info always, Live only while behind and Last only with a previous channel", () => {
    expect(actionsOf(false, false)).toEqual(["info"]);
    expect(actionsOf(false, true)).toEqual(["info", "last"]);
    expect(actionsOf(true, false)).toEqual(["live", "info"]);
    expect(actionsOf(true, true)).toEqual(["live", "info", "last"]);
  });

  it("uses Fire's words", () => {
    expect(ACTION_WORDS).toEqual({ live: "Live", info: "Info", last: "Last" });
    expect(CHIP_NAMES).toEqual({
      audio: "Audio",
      subtitles: "Subtitles",
      version: "Version",
    });
  });

  it("the focus is the chosen button while shown, else the first (Live went)", () => {
    expect(focusedOf(["live", "last"], "last")).toBe("last");
    expect(focusedOf(["last"], "live")).toBe("last");
    expect(focusedOf([], "live")).toBeNull();
    expect(focusedOf(["last"], null)).toBe("last");
  });

  it("Left and Right move one button and stop at the ends", () => {
    const both = ["live", "last"] as const;
    expect(moveFocus(both, "live", "right")).toBe("last");
    expect(moveFocus(both, "last", "right")).toBe("last");
    expect(moveFocus(both, "last", "left")).toBe("live");
    expect(moveFocus(both, "live", "left")).toBe("live");
    expect(moveFocus(["last"], "last", "right")).toBe("last");
    expect(moveFocus([], "live", "right")).toBeNull();
  });
});

describe("the chips (Fire BannerActions.kt `Chips`)", () => {
  const rich = trackPickers(playing());
  const plain = trackPickers(playingPlain());

  it("shows Audio, Subtitles and Version when what plays is known, with their words", () => {
    expect(chipsShown(rich)).toEqual(["audio", "subtitles", "version"]);
    const row = rowViewOf(false, {
      hasLast: false,
      focus: "audio",
      pickers: rich,
      picker: null,
    });
    expect(row?.chips.map((c) => `${c.name} ${c.value}`)).toEqual([
      "Audio English 5.1",
      "Subtitles Off",
      "Version 1080p · HEVC",
    ]);
  });

  it("says None for an item with no subtitle tracks, and shows a chip with nothing to choose from without a focus", () => {
    const row = rowViewOf(false, {
      hasLast: false,
      focus: null,
      pickers: plain,
      picker: null,
    });
    expect(row?.chips.map((c) => [c.name, c.value, c.focusable])).toEqual([
      ["Audio", "English 2.0", false],
      ["Subtitles", "None", false],
      ["Version", "1080p · HEVC", false],
    ]);
  });

  it("hides Audio and Version when the pickers do not know what plays, and every chip before the first look", () => {
    expect(chipsShown(null)).toEqual([]);
    const unknown = trackPickers(
      playing({ sourceId: { value: "missing" } as never }),
    );
    expect(chipsShown(unknown)).toEqual(["subtitles"]);
    expect(
      rowViewOf(false, {
        hasLast: false,
        focus: null,
        pickers: unknown,
        picker: null,
      })?.chips[0].value,
    ).toBe("Unknown");
  });

  it("only a chip with a choice takes the focus, after Live, Info and Last", () => {
    expect(itemsOf(true, true, rich)).toEqual([
      "live",
      "info",
      "last",
      "audio",
      "subtitles",
    ]);
    expect(itemsOf(false, false, plain)).toEqual(["info"]);
    expect(itemsOf(false, true, null)).toEqual(["info", "last"]);
  });

  it("Left and Right walk from the buttons across the chips", () => {
    const items = itemsOf(false, true, rich);
    expect(moveFocus(items, "last", "right")).toBe("audio");
    expect(moveFocus(items, "audio", "right")).toBe("subtitles");
    expect(moveFocus(items, "subtitles", "right")).toBe("subtitles");
    expect(moveFocus(items, "audio", "left")).toBe("last");
  });

  it("says 'Converting for this TV' only for a transcode, and nothing without a row", () => {
    expect(rowViewOf(false, null)).toBeNull();
    const state = (pickers: typeof rich): RowState => ({
      hasLast: false,
      focus: "audio",
      pickers,
      picker: null,
    });
    expect(rowViewOf(false, state(rich))?.transcoding).toBe(true);
    expect(
      rowViewOf(false, state(trackPickers(playing({ transcoding: false }))))
        ?.transcoding,
    ).toBe(false);
  });

  it("marks the focused item, button or chip", () => {
    const row = rowViewOf(true, {
      hasLast: true,
      focus: "subtitles",
      pickers: rich,
      picker: null,
    });
    expect(row?.buttons).toEqual([
      { key: "live", focused: false },
      { key: "info", focused: false },
      { key: "last", focused: false },
    ]);
    expect(row?.chips.map((c) => c.focused)).toEqual([false, true, false]);
    // Live went while it had the focus: Info has it.
    const gone = rowViewOf(false, {
      hasLast: true,
      focus: "live",
      pickers: rich,
      picker: null,
    });
    expect(gone?.buttons).toEqual([
      { key: "info", focused: true },
      { key: "last", focused: false },
    ]);
  });
});

describe("the picker (Fire TrackPicker.kt)", () => {
  const rich = trackPickers(playing());

  it("opens on the row that plays, and not for a chip with no choice", () => {
    expect(openPicker(rich, "audio")).toEqual({
      kind: "audio",
      focus: 0,
      top: 0,
    });
    expect(
      openPicker(trackPickers(playing({ audioIndex: 2 })), "audio")?.focus,
    ).toBe(1);
    expect(openPicker(trackPickers(playingPlain()), "audio")).toBeNull();
    expect(openPicker(null, "audio")).toBeNull();
  });

  it("lists Off, the tracks and Server default, marks what plays and says the pause once", () => {
    const open = openPicker(rich, "subtitles") as PickerOpen;
    const view = rowViewOf(false, {
      hasLast: false,
      focus: "subtitles",
      pickers: rich,
      picker: open,
    })?.picker;
    expect(view?.rows.map((r) => r.label)).toEqual([
      "Off",
      "English · Text",
      "Spanish · Text",
      "Server default",
    ]);
    expect(view?.rows.map((r) => r.current)).toEqual([
      true,
      false,
      false,
      false,
    ]);
    expect(view?.focus).toBe(0);
    expect(view?.heading).toBe(true);
    expect(view?.rows.some((r) => r.pause)).toBe(false);
  });

  it("Up and Down move one row and stop at the ends", () => {
    const open = openPicker(rich, "audio") as PickerOpen;
    expect(movePicker(open, 2, "up").focus).toBe(0);
    const down = movePicker(open, 2, "down");
    expect(down.focus).toBe(1);
    expect(movePicker(down, 2, "down").focus).toBe(1);
  });

  it("shows eight rows and scrolls to keep the focus in view", () => {
    let open: PickerOpen = { kind: "audio", focus: 0, top: 0 };
    for (let i = 0; i < 9; i++) open = movePicker(open, 12, "down");
    expect(open).toEqual({ kind: "audio", focus: 9, top: 9 - PICKER_ROWS + 1 });
    for (let i = 0; i < 9; i++) open = movePicker(open, 12, "up");
    expect(open).toEqual({ kind: "audio", focus: 0, top: 0 });
  });

  it("Select's row is the one under the D-pad, with the choice to hand back", () => {
    const open = movePicker(openPicker(rich, "audio") as PickerOpen, 2, "down");
    expect(pickedRow(rich, open)?.choice).toMatchObject({
      kind: "audio",
      index: 2,
    });
  });
});

describe("a switch that did not take (Fire Switching.kt, BannerActions.kt `Chip`)", () => {
  const rich = trackPickers(playing());

  it("names the chip and the label of each kind of choice", () => {
    expect(switchOf("audio")).toEqual({
      chip: "audio",
      label: "switchingAudio",
    });
    for (const kind of [
      "subtitle",
      "subtitleOff",
      "subtitleServerDefault",
    ] as const) {
      expect(switchOf(kind)).toEqual({
        chip: "subtitles",
        label: "switchingSubtitles",
      });
    }
    expect(switchOf("version")).toEqual({
      chip: "version",
      label: "switchingVersion",
    });
  });

  it("the failed chip says Couldn't switch, and a screen reader still hears what plays", () => {
    const row = rowViewOf(false, {
      hasLast: false,
      focus: "audio",
      pickers: rich,
      picker: null,
      failed: "audio",
    });
    const [audio, subtitles] = row?.chips ?? [];
    expect(chipShown(audio)).toBe("Couldn't switch");
    expect(chipSpoken(audio)).toBe("Audio, couldn't switch, still English 5.1");
    expect(audio.failed).toBe(true);
    expect(chipShown(subtitles)).toBe("Off");
    expect(chipSpoken(subtitles)).toBe("Subtitles: Off");
  });
});
