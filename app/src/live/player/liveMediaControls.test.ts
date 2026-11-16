// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type { ITimeValue } from "@amazon-devices/kepler-media-controls";

import {
  CommandGate,
  ECHO_WINDOW_MS,
  LiveMediaControlHandler,
} from "./liveMediaControls";
import type { LiveCommand } from "./liveMediaControls";

// The real module is native to Vega, so an empty base class stands in for it.
jest.mock(
  "@amazon-devices/react-native-w3cmedia",
  () => ({ KeplerMediaControlHandler: class {} }),
  { virtual: true },
);

// The handlers never read a time value, so any stand-in is good enough here.
const ANY_TIME_VALUE = 0 as unknown as ITimeValue;

describe("CommandGate", () => {
  it("accepts a media control command when no key was handled", () => {
    const gate = new CommandGate();
    expect(gate.accept("play", 0)).toBe(true);
    expect(gate.accept("toggle", 0)).toBe(true);
    expect(gate.accept("ahead", 0)).toBe(true);
  });

  it("refuses the echo of a key it handled, and only once", () => {
    const gate = new CommandGate();
    gate.keyHandled("pause", 1_000);
    expect(gate.accept("pause", 1_000)).toBe(false);
    // The refusal consumed the key, so a genuine second command gets through.
    expect(gate.accept("pause", 1_000)).toBe(true);
  });

  it("treats play, pause and toggle as the same kind", () => {
    const gate = new CommandGate();
    gate.keyHandled("toggle", 0);
    expect(gate.accept("pause", 500)).toBe(false);
  });

  it("refuses an echo right up to the end of the window", () => {
    const gate = new CommandGate();
    gate.keyHandled("play", 0);
    expect(gate.accept("play", ECHO_WINDOW_MS)).toBe(false);
  });

  it("accepts a command just after the window has passed", () => {
    const gate = new CommandGate();
    gate.keyHandled("play", 0);
    expect(gate.accept("play", ECHO_WINDOW_MS + 1)).toBe(true);
  });

  it("accepts a command when the clock runs behind the handled key", () => {
    const gate = new CommandGate();
    gate.keyHandled("play", 5_000);
    expect(gate.accept("play", 4_000)).toBe(true);
  });

  it("keeps ahead and back apart from each other and from playback", () => {
    const gate = new CommandGate();
    gate.keyHandled("back", 0);
    expect(gate.accept("ahead", 10)).toBe(true);
    expect(gate.accept("play", 10)).toBe(true);
    expect(gate.accept("back", 10)).toBe(false);
  });
});

describe("LiveMediaControlHandler", () => {
  function makeHandler(): {
    readonly seen: LiveCommand[];
    readonly handler: LiveMediaControlHandler;
  } {
    const seen: LiveCommand[] = [];
    const handler = new LiveMediaControlHandler((command) => {
      seen.push(command);
    });
    return { seen, handler };
  }

  it("forwards the playback commands", async () => {
    const { seen, handler } = makeHandler();
    await handler.handlePlay();
    await handler.handlePause();
    await handler.handleTogglePlayPause();
    expect(seen).toEqual(["play", "pause", "toggle"]);
  });

  it("forwards skips in both directions", async () => {
    const { seen, handler } = makeHandler();
    await handler.handleFastForward();
    await handler.handleSkipForward(ANY_TIME_VALUE);
    await handler.handleRewind();
    await handler.handleSkipBackward(ANY_TIME_VALUE);
    expect(seen).toEqual(["ahead", "ahead", "back", "back"]);
  });

  it("ignores the commands a live channel cannot serve", async () => {
    const { seen, handler } = makeHandler();
    await handler.handleSeek(ANY_TIME_VALUE);
    await handler.handleSetPlaybackSpeed(2);
    await handler.handleStartOver();
    await handler.handleNext();
    await handler.handlePrevious();
    await handler.handleStop();
    expect(seen).toEqual([]);
  });

  it("resolves every ignored command without acting", async () => {
    const { handler } = makeHandler();
    await expect(handler.handleStop()).resolves.toBeUndefined();
    await expect(handler.handleSeek(ANY_TIME_VALUE)).resolves.toBeUndefined();
  });

  it("does not reject when the command listener throws", async () => {
    const handler = new LiveMediaControlHandler(() => {
      throw new Error("listener failed");
    });
    await expect(handler.handlePlay()).resolves.toBeUndefined();
    await expect(handler.handleTogglePlayPause()).resolves.toBeUndefined();
    await expect(
      handler.handleSkipForward(ANY_TIME_VALUE),
    ).resolves.toBeUndefined();
    await expect(
      handler.handleSkipBackward(ANY_TIME_VALUE),
    ).resolves.toBeUndefined();
  });
});
