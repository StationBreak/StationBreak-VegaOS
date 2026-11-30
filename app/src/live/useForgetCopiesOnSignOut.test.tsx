import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import {
  AccessToken,
  serverAddress,
  serverId,
  userId,
  type Session,
} from "@stationbreak/core";
import { SessionHolder } from "../session/sessionHolder";
import type { PlaybackSource } from "./playbackSource";
import { useForgetCopiesOnSignOut } from "./useForgetCopiesOnSignOut";

// The App's sign-out hook for the source's failed-copy memory: the holder's notice with no session, once, and nothing on a sign-in.

const SESSION = {
  userId: userId("user0001"),
  token: new AccessToken("synthetic-token-0001"),
  server: {
    id: serverId("fedcba9876543210fedcba9876543210"),
    name: "Synthetic",
    version: "12.0.0",
  },
  address: serverAddress("Https", "media.example", 443),
  acknowledgement: null,
  isAdministrator: false,
} as unknown as Session;

function Probe(props: { holder: SessionHolder; playback: PlaybackSource }) {
  useForgetCopiesOnSignOut(props.holder, props.playback);
  return null;
}

const source = (forget?: () => void): PlaybackSource =>
  ({
    describe: () => Promise.reject(new Error("unused")),
    forgetFailedCopies: forget,
  }) as unknown as PlaybackSource;

describe("forgetting failed copies when the user signs out", () => {
  it("calls the source's hook once on holder.clear(), not on holder.set()", () => {
    const holder = new SessionHolder();
    const forget = jest.fn();
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => {
      tree = TestRenderer.create(
        <Probe holder={holder} playback={source(forget)} />,
      );
    });
    holder.set(SESSION);
    expect(forget).not.toHaveBeenCalled();
    holder.clear();
    expect(forget).toHaveBeenCalledTimes(1);
    // A clear with nothing held is silent (the holder says nothing).
    holder.clear();
    expect(forget).toHaveBeenCalledTimes(1);
    act(() => tree.unmount());
  });

  it("is unsubscribed on unmount", () => {
    const holder = new SessionHolder();
    const forget = jest.fn();
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => {
      tree = TestRenderer.create(
        <Probe holder={holder} playback={source(forget)} />,
      );
    });
    act(() => tree.unmount());
    holder.set(SESSION);
    holder.clear();
    expect(forget).not.toHaveBeenCalled();
  });

  it("a source with no hook is no problem", () => {
    const holder = new SessionHolder();
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => {
      tree = TestRenderer.create(
        <Probe holder={holder} playback={source(undefined)} />,
      );
    });
    holder.set(SESSION);
    expect(() => holder.clear()).not.toThrow();
    act(() => tree.unmount());
  });

  it("follows a new source: the old one is not told afterwards", () => {
    const holder = new SessionHolder();
    const first = jest.fn();
    const second = jest.fn();
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => {
      tree = TestRenderer.create(
        <Probe holder={holder} playback={source(first)} />,
      );
    });
    act(() => {
      tree.update(<Probe holder={holder} playback={source(second)} />);
    });
    holder.set(SESSION);
    holder.clear();
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
    act(() => tree.unmount());
  });
});
