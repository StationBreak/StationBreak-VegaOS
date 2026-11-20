// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import {
  COOKIE_CLEAR_DEADLINE_MS,
  nativeCookieJar,
  type ClearsCookies,
} from "./cookieJar";

describe("the native cookie jar", () => {
  it("asks the platform to clear once, and is done when it answers", async () => {
    const calls: number[] = [];
    const networking: ClearsCookies = {
      clearCookies: (done) => {
        calls.push(1);
        done(true);
      },
    };
    await nativeCookieJar(networking).clear();
    expect(calls).toHaveLength(1);
  });

  it("a platform that answers false (nothing was there) is also done", async () => {
    await expect(
      nativeCookieJar({ clearCookies: (done) => done(false) }).clear(),
    ).resolves.toBeUndefined();
  });

  it("with no clear call on the platform it resolves and does nothing", async () => {
    await expect(nativeCookieJar(undefined).clear()).resolves.toBeUndefined();
    await expect(nativeCookieJar({}).clear()).resolves.toBeUndefined();
  });

  it("a platform that answers after the deadline adds nothing to the trace", async () => {
    jest.useFakeTimers();
    try {
      let late: (removed: boolean) => void = () => undefined;
      const pending = nativeCookieJar({
        clearCookies: (done) => {
          late = done;
        },
      }).clear();
      await jest.advanceTimersByTimeAsync(COOKIE_CLEAR_DEADLINE_MS);
      await pending;
      expect(() => late(true)).not.toThrow();
    } finally {
      jest.useRealTimers();
    }
  });

  it("a platform call that throws still resolves, and says nothing about the error", async () => {
    const jar = nativeCookieJar({
      clearCookies: () => {
        throw new Error("synthetic secret text");
      },
    });
    await expect(jar.clear()).resolves.toBeUndefined();
  });

  describe("a platform that never answers", () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    it("resolves at the deadline, so a sign-out is never held up for good", async () => {
      let settled = false;
      const pending = nativeCookieJar({ clearCookies: () => undefined })
        .clear()
        .then(() => {
          settled = true;
        });
      await jest.advanceTimersByTimeAsync(COOKIE_CLEAR_DEADLINE_MS - 1);
      expect(settled).toBe(false);
      await jest.advanceTimersByTimeAsync(1);
      await pending;
      expect(settled).toBe(true);
    });

    it("leaves no timer behind when the platform answers in time", async () => {
      await nativeCookieJar({ clearCookies: (done) => done(true) }).clear();
      expect(jest.getTimerCount()).toBe(0);
    });
  });
});
