import { quietPlatformLogs } from "./platformLogging";

// The real `LogUtil` of the media package (plain JavaScript, loadable under Jest): the level it is left at is the
// guarantee that no INFO line with a text track's URI and no WARN line with a cue's text is printed.
const { LogUtil } = jest.requireActual<{
  readonly LogUtil: { getLogLevel(): number; setLogLevel(level: number): void };
}>("@amazon-devices/react-native-w3cmedia/dist/LogUtils");

const INFO = 3;
const NONE = 0;

describe("quietPlatformLogs", () => {
  beforeEach(() => LogUtil.setLogLevel(INFO));

  it("turns the media package's logging off, in a debug build as in a release build", () => {
    expect(quietPlatformLogs()).toBe(true);
    expect(LogUtil.getLogLevel()).toBe(NONE);
  });

  it("says no when the package's logging cannot be reached, without throwing", () => {
    jest.isolateModules(() => {
      jest.doMock("@amazon-devices/react-native-w3cmedia/dist/LogUtils", () => {
        throw new Error("synthetic");
      });
      const fresh =
        jest.requireActual<typeof import("./platformLogging")>(
          "./platformLogging",
        );
      expect(fresh.quietPlatformLogs()).toBe(false);
    });
  });

  it("says no when the level did not take: the answer is the level read back, not the call made", () => {
    jest.isolateModules(() => {
      jest.doMock(
        "@amazon-devices/react-native-w3cmedia/dist/LogUtils",
        () => ({
          LogUtil: { setLogLevel: () => undefined, getLogLevel: () => INFO },
        }),
      );
      const fresh =
        jest.requireActual<typeof import("./platformLogging")>(
          "./platformLogging",
        );
      expect(fresh.quietPlatformLogs()).toBe(false);
    });
  });
});
