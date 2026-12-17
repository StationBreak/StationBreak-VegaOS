import { pausedKeyOf, digitOf, eventWordOf, pictureKeyOf } from "./liveKeys";

describe("pictureKeyOf", () => {
  // The Fire's TransportKeys (94c4c413, :17-21): Media Play/Pause toggles, Media Play only plays, Media Pause only pauses.
  it("maps the toggle key in every spelling", () => {
    for (const name of ["playpause", "play_pause", "media_play_pause"]) {
      expect(pictureKeyOf(name, false)).toBe("playPause");
    }
  });

  it("maps Play and Pause to one-way keys with the one-way switch on", () => {
    expect(pictureKeyOf("play", false, true)).toBe("play");
    expect(pictureKeyOf("pause", false, true)).toBe("pause");
  });

  it("by default Play, Pause and PlayPause all toggle (the stick sends every play/pause key as play)", () => {
    expect(pictureKeyOf("play", false)).toBe("playPause");
    expect(pictureKeyOf("pause", false)).toBe("playPause");
    expect(pictureKeyOf("playpause", false)).toBe("playPause");
  });

  it("with the one-way switch off, Play and Pause toggle as before", () => {
    expect(pictureKeyOf("play", false, false)).toBe("playPause");
    expect(pictureKeyOf("pause", false, false)).toBe("playPause");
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
    // Select opens the Select banner's buttons; Info keeps the plain banner (the Info overlay is not built).
    expect(pictureKeyOf("select", false)).toBe("actions");
    expect(pictureKeyOf("info", false)).toBe("banner");
    expect(pictureKeyOf("left", false)).toBe("left");
    expect(pictureKeyOf("right", false)).toBe("right");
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

describe("digitOf (a channel number typed on the picture; a Vega addition, the Fire has none)", () => {
  // The platform's names for number keys are not known; the plain digit and the common prefixed forms are all accepted, and the stick's
  // `tv:raw` trace shows which one it really sends.
  const forms = (n: number) => [
    String(n),
    `digit${n}`,
    `digit_${n}`,
    `num${n}`,
    `num_${n}`,
    `numpad${n}`,
    `numpad_${n}`,
    `NUMPAD${n}`,
    `number_${n}`,
    `key_${n}`,
  ];
  test.each([0, 1, 2, 3, 4, 5, 6, 7, 8, 9])(
    "every form of %i is that digit",
    (n) => {
      for (const name of forms(n)) expect(digitOf(name)).toBe(n);
    },
  );

  test.each([
    "",
    "10",
    "a",
    "up",
    "select",
    "numpad_add",
    "numpad",
    "digit",
    "1a",
    " 5",
    "5 ",
    "-1",
    "１",
  ])("%j is not a digit", (name) => {
    expect(digitOf(name)).toBeNull();
  });

  test("a digit is not a picture key (the flips, Menu and the rest keep their own)", () => {
    for (let n = 0; n < 10; n++)
      expect(pictureKeyOf(String(n), true)).toBeNull();
  });
});

describe("pausedKeyOf (Fire v1.0.0 `scrubbing`)", () => {
  it("OK plays, Left and Right step back and ahead, nothing else is its", () => {
    expect(pausedKeyOf("select")).toBe("play");
    expect(pausedKeyOf("left")).toBe("stepBack");
    expect(pausedKeyOf("right")).toBe("stepAhead");
    for (const other of ["up", "down", "menu", "info", "back", "7"]) {
      expect(pausedKeyOf(other)).toBeNull();
    }
  });
});
