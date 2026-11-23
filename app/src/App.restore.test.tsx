// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The App's launch with a stored session (issue #60, docs/design/secret-store.md §3, §6): "Checking your server…" until the
// restore settles; a held restore starts the server load through the real holder and `watchSessions`; sign-in when
// nothing was restored; nothing set after an unmount or by a superseded restore; Back on the failed screen signs out.
// The screens, the load and the service are stood in for; the holder is the real one. Synthetic data only.

import React from "react";
import { Text } from "react-native";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import type { MediaServerError, Session } from "@stationbreak/core";
import type { RestoreResult } from "./session";
import { SessionHolder } from "./session/sessionHolder";

const mockHolder = { current: new SessionHolder() };
const mockRestore = jest.fn<Promise<RestoreResult>, []>();
const mockStoredAddress = jest.fn<Promise<string | null>, []>(async () => null);
const mockService = {
  server: {},
  restore: () => mockRestore(),
  storedAddress: () => mockStoredAddress(),
  reopen: jest.fn(),
  close: jest.fn(),
  signOut: jest.fn(() => {
    mockHolder.current.clear();
    return Promise.resolve();
  }),
  abandonAttempts: jest.fn(),
};
jest.mock("./composition", () => ({
  createAppServices: () => ({
    holder: mockHolder.current,
    media: {},
    service: mockService,
  }),
}));

// The server load: each one the App starts is recorded, and settles when the test says so.
const mockLoads: {
  session: unknown;
  settle: (result: unknown) => void;
}[] = [];
jest.mock("./data", () => {
  const actual = jest.requireActual("./data");
  return {
    ...actual,
    ServerLineupSource: class {
      readonly kind = "server";
      readonly mockSession: unknown;
      constructor(_server: unknown, mockSession: unknown) {
        this.mockSession = mockSession;
      }
      load() {
        return new Promise((resolve) => {
          mockLoads.push({ session: this.mockSession, settle: resolve });
        });
      }
    },
  };
});
// Every render of the sign-in screen, so a test can see that none happened.
const mockSignInRenders: {
  count: number;
  props: { initialAddress?: string | null; notice?: string | null };
} = { count: 0, props: {} };
jest.mock("./signin", () => {
  const { Text: T } = jest.requireActual("react-native");
  return {
    SignInScreen: (props: {
      initialAddress?: string | null;
      notice?: string | null;
    }) => {
      mockSignInRenders.count++;
      mockSignInRenders.props = props;
      return <T>sign-in screen</T>;
    },
  };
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

const SESSION = { synthetic: true } as unknown as Session;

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

async function mount(element: React.ReactElement): Promise<ReactTestRenderer> {
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(element);
  });
  return tree;
}

/** Lets the App's 100 ms "let Loading paint" timer run, so the load is started. */
async function startLoads(): Promise<void> {
  await act(async () => {
    jest.advanceTimersByTime(150);
  });
}

describe("App launch", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockHolder.current = new SessionHolder();
    mockRestore.mockReset();
    mockStoredAddress.mockReset();
    mockStoredAddress.mockResolvedValue(null);
    mockSignInRenders.props = {};
    mockService.signOut.mockClear();
    mockService.close.mockClear();
    mockLoads.length = 0;
    mockSignInRenders.count = 0;
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('shows "Checking your server…" while the restore runs, then sign-in when nothing was restored', async () => {
    const restore = deferred<RestoreResult>();
    mockRestore.mockReturnValue(restore.promise);
    const tree = await mount(<App />);
    expect(texts(tree)).toContain("Checking your server…");
    expect(texts(tree)).not.toContain("sign-in screen");
    await act(async () => {
      restore.resolve({ kind: "signedOut" });
    });
    expect(texts(tree)).toContain("sign-in screen");
    expect(texts(tree)).not.toContain("Checking your server…");
    act(() => tree.unmount());
  });

  it("a held restore starts the server load for that session, through the holder", async () => {
    mockRestore.mockImplementation(async () => {
      // As the real restore does: the store and the server are asked first, so the session arrives after the App's
      // effects have subscribed.
      await Promise.resolve();
      mockHolder.current.set(SESSION);
      return { kind: "held" } as RestoreResult;
    });
    const tree = await mount(<App />);
    await startLoads();
    expect(mockLoads).toHaveLength(1);
    expect(mockLoads[0].session).toBe(SESSION);
    expect(texts(tree)).toContain("Loading...");
    expect(texts(tree)).not.toContain("sign-in screen");
    act(() => tree.unmount());
  });

  it("Back on the failed screen signs out (the stored session is cleared) and returns to sign-in", async () => {
    mockRestore.mockImplementation(async () => {
      // As the real restore does: the store and the server are asked first, so the session arrives after the App's
      // effects have subscribed.
      await Promise.resolve();
      mockHolder.current.set(SESSION);
      return { kind: "held" } as RestoreResult;
    });
    const tree = await mount(<App />);
    await startLoads();
    await act(async () => {
      mockLoads[0].settle({
        kind: "failure",
        error: { kind: "Timeout", causes: [] },
      });
    });
    // The Back action: the outermost node with a press handler that shows "Back".
    const back = tree.root
      .findAll((node) => typeof node.props.onPress === "function")
      .find((node) =>
        node.findAllByType(Text).some((t) => t.props.children === "Back"),
      );
    if (back === undefined) throw new Error("no Back on the failed screen");
    await act(async () => {
      back.props.onPress();
    });
    expect(mockService.signOut).toHaveBeenCalledTimes(1);
    expect(mockHolder.current.current()).toBeNull();
    expect(texts(tree)).toContain("sign-in screen");
    act(() => tree.unmount());
  });

  it("a restore superseded by a remount (StrictMode) sets nothing; the current one decides", async () => {
    const first = deferred<RestoreResult>();
    const second = deferred<RestoreResult>();
    mockRestore
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    const tree = await mount(
      <React.StrictMode>
        <App />
      </React.StrictMode>,
    );
    expect(mockRestore).toHaveBeenCalledTimes(2);
    await act(async () => {
      first.resolve({ kind: "signedOut" });
    });
    expect(texts(tree)).toContain("Checking your server…");
    expect(texts(tree)).not.toContain("sign-in screen");
    await act(async () => {
      second.resolve({ kind: "signedOut" });
    });
    expect(texts(tree)).toContain("sign-in screen");
    act(() => tree.unmount());
  });

  it("a restore that settles after the unmount sets nothing: the sign-in screen is never rendered", async () => {
    // React 18 no longer warns about a state update after an unmount, so what is checked is that nothing renders.
    const restore = deferred<RestoreResult>();
    mockRestore.mockReturnValue(restore.promise);
    const tree = await mount(<App />);
    act(() => tree.unmount());
    await act(async () => {
      restore.resolve({ kind: "signedOut" });
    });
    expect(mockService.close).toHaveBeenCalled();
    expect(mockSignInRenders.count).toBe(0);
  });

  const pressed = async (tree: ReactTestRenderer, label: string) => {
    const target = tree.root
      .findAll((node) => typeof node.props.onPress === "function")
      .find((node) =>
        node.findAllByType(Text).some((t) => t.props.children === label),
      );
    if (target === undefined) throw new Error(`no ${label}`);
    await act(async () => {
      target.props.onPress();
    });
  };

  it("a signed-out launch opens sign-in with the remembered address and no notice", async () => {
    mockStoredAddress.mockResolvedValue("https://media.example");
    mockRestore.mockResolvedValue({ kind: "signedOut" });
    const tree = await mount(<App />);
    expect(texts(tree)).toContain("sign-in screen");
    expect(mockSignInRenders.props.initialAddress).toBe(
      "https://media.example",
    );
    expect(mockSignInRenders.props.notice ?? null).toBeNull();
    act(() => tree.unmount());
  });

  it.each([
    [
      { kind: "SessionExpired", causes: [] } satisfies MediaServerError,
      "The server no longer accepts this sign-in.",
    ],
    [
      { kind: "ServerMismatch", causes: [] } satisfies MediaServerError,
      "The server at this address is not the one you signed in to before.",
    ],
  ])(
    "a refused session (%j) opens sign-in with Fire's one line why",
    async (error, line) => {
      mockRestore.mockResolvedValue({ kind: "refused", error });
      const tree = await mount(<App />);
      expect(texts(tree)).toContain("sign-in screen");
      expect(mockSignInRenders.props.notice).toBe(line);
      act(() => tree.unmount());
    },
  );

  it("an unavailable server keeps the user on the launch screen with the Fire title, Retry and Change server", async () => {
    mockRestore.mockResolvedValue({
      kind: "unavailable",
      error: { kind: "Timeout", causes: [] },
    });
    const tree = await mount(<App />);
    expect(texts(tree)).toContain("Can’t connect to your server");
    expect(texts(tree)).not.toContain("sign-in screen");
    expect(mockSignInRenders.count).toBe(0);
    act(() => tree.unmount());
  });

  it("Retry asks again: the checking line shows, then the new answer decides", async () => {
    const again = deferred<RestoreResult>();
    mockRestore
      .mockResolvedValueOnce({
        kind: "unavailable",
        error: { kind: "Timeout", causes: [] },
      })
      .mockReturnValueOnce(again.promise);
    const tree = await mount(<App />);
    await pressed(tree, "Retry");
    expect(mockRestore).toHaveBeenCalledTimes(2);
    expect(texts(tree)).toContain("Checking your server…");
    await act(async () => {
      again.resolve({ kind: "signedOut" });
    });
    expect(texts(tree)).toContain("sign-in screen");
    act(() => tree.unmount());
  });

  it("Change server opens sign-in with the stored address still in the field (as the Fire app does)", async () => {
    mockStoredAddress.mockResolvedValue("https://media.example");
    mockRestore.mockResolvedValue({
      kind: "unavailable",
      error: { kind: "Timeout", causes: [] },
    });
    const tree = await mount(<App />);
    // An unavailable launch has not read the address yet; Change server must still show it.
    await pressed(tree, "Change server");
    expect(texts(tree)).toContain("sign-in screen");
    expect(mockSignInRenders.props.initialAddress).toBe(
      "https://media.example",
    );
    act(() => tree.unmount());
  });

  it("a restore that rejects (it never should) does not leave the launch on the checking line", async () => {
    mockRestore.mockRejectedValue(new Error("synthetic"));
    const tree = await mount(<App />);
    expect(texts(tree)).toContain("sign-in screen");
    expect(texts(tree)).not.toContain("Checking your server…");
    act(() => tree.unmount());
  });
});
