// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The App's launch with a stored session (issue #60, docs/design/secret-store.md §3): "Signing in..." until the restore
// settles, then sign-in when nothing was restored, and nothing set after an unmount. The screens and the composition
// root are stood in for; synthetic data only.

import React from "react";
import { Text } from "react-native";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

const mockRestore = jest.fn<Promise<boolean>, []>();
const mockService = {
  restore: () => mockRestore(),
  reopen: jest.fn(),
  close: jest.fn(),
  signOut: jest.fn(() => Promise.resolve()),
  abandonAttempts: jest.fn(),
};
jest.mock("./composition", () => {
  const { SessionHolder } = jest.requireActual("./session/sessionHolder");
  return {
    createAppServices: () => ({
      holder: new SessionHolder(),
      media: {},
      service: mockService,
    }),
  };
});
jest.mock("./signin", () => {
  const { Text: T } = jest.requireActual("react-native");
  return { SignInScreen: () => <T>sign-in screen</T> };
});
jest.mock("./live", () => ({
  LiveScreen: () => null,
  ServerPlaybackSource: class {},
  SyntheticPlaybackSource: class {},
  vegaCapabilities: () => ({}),
}));
jest.mock("./channels/ChannelsRoute", () => ({ ChannelsRoute: () => null }));
jest.mock("./report", () => ({
  conditions: () => ({}),
  postFocus: jest.fn(),
  postReport: jest.fn(),
}));
jest.mock("./live/report/playbackReporter", () => ({
  PlaybackReporter: class {},
}));
jest.mock("@shopify/flash-list", () => ({ FlashList: () => null }));
jest.mock("./debugTrace", () => ({ trace: jest.fn(), traceError: jest.fn() }));

import { App } from "./App";

function texts(tree: ReactTestRenderer): string[] {
  return tree.root
    .findAllByType(Text)
    .map((node) => [node.props.children].flat().join(""));
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

describe("App launch", () => {
  beforeEach(() => mockRestore.mockReset());

  it('shows "Signing in..." while the restore runs, then sign-in when nothing was restored', async () => {
    const restore = deferred<boolean>();
    mockRestore.mockReturnValue(restore.promise);
    let tree!: ReactTestRenderer;
    await act(async () => {
      tree = create(<App />);
    });
    expect(texts(tree)).toContain("Signing in...");
    expect(texts(tree)).not.toContain("sign-in screen");
    await act(async () => {
      restore.resolve(false);
    });
    expect(texts(tree)).toContain("sign-in screen");
    expect(texts(tree)).not.toContain("Signing in...");
    act(() => tree.unmount());
  });

  it("a restore that settles after the unmount sets nothing", async () => {
    const restore = deferred<boolean>();
    mockRestore.mockReturnValue(restore.promise);
    const error = jest
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    try {
      let tree!: ReactTestRenderer;
      await act(async () => {
        tree = create(<App />);
      });
      act(() => tree.unmount());
      await act(async () => {
        restore.resolve(false);
      });
      expect(mockService.close).toHaveBeenCalled();
      expect(error).not.toHaveBeenCalled();
    } finally {
      error.mockRestore();
    }
  });

  it("a held restore leaves the screen to the load the session starts", async () => {
    mockRestore.mockResolvedValue(true);
    let tree!: ReactTestRenderer;
    await act(async () => {
      tree = create(<App />);
    });
    expect(texts(tree)).not.toContain("sign-in screen");
    act(() => tree.unmount());
  });
});
