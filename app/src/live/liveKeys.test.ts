import { eventWordOf, pictureKeyOf } from "./liveKeys";

describe("pictureKeyOf", () => {
  it("maps the play/pause key in every spelling", () => {
    const names = [
      "playpause",
      "play_pause",
      "play",
      "pause",
      "media_play_pause",
    ];
    for (const name of names) {
      expect(pictureKeyOf(name, false)).toBe("playPause");
    }
  });

  it("maps the step keys in both naming styles", () => {
    for (const name of ["rewind", "skip_backward"]) {
      expect(pictureKeyOf(name, false)).toBe("stepBack");
    }
    for (const name of ["fastforward", "fast_forward", "skip_forward"]) {
      expect(pictureKeyOf(name, false)).toBe("stepAhead");
    }
  });

  it("keeps the existing mappings", () => {
    expect(pictureKeyOf("up", false)).toBe("flipUp");
    expect(pictureKeyOf("channel_up", false)).toBe("flipUp");
    expect(pictureKeyOf("down", false)).toBe("flipDown");
    expect(pictureKeyOf("channel_down", false)).toBe("flipDown");
    expect(pictureKeyOf("select", false)).toBe("banner");
    expect(pictureKeyOf("info", false)).toBe("banner");
    // Menu is the previous-channel toggle (the reference: the picture's Menu key), not the banner.
    expect(pictureKeyOf("menu", false)).toBe("recall");
  });

  it("maps the debug key only in debug builds", () => {
    expect(pictureKeyOf("red", true)).toBe("results");
    expect(pictureKeyOf("context_menu", true)).toBe("results");
    expect(pictureKeyOf("red", false)).toBeNull();
    expect(pictureKeyOf("context_menu", false)).toBeNull();
  });

  it("answers null for a name it does not know", () => {
    expect(pictureKeyOf("blue", false)).toBeNull();
    expect(pictureKeyOf("", false)).toBeNull();
  });
});

describe("eventWordOf (the trace word for a key the picture does not use)", () => {
  it("names the keys a stick investigation needs, and nothing else", () => {
    for (const name of ["back", "guide", "home", "stop"]) {
      expect(eventWordOf(name)).toBe(name);
    }
    for (const name of ["unknown", "num_5", "Some Text 1.2.3.4", "", "BACK"]) {
      expect(eventWordOf(name)).toBe("other");
    }
  });
});
