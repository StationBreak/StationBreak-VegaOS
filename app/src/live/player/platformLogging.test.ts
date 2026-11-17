import { quietPlatformLogs } from "./platformLogging";

// The real `LogUtil` of the media package (plain JavaScript, loadable under Jest): the level it is left at is the
// guarantee that no INFO line with a text track's URI and no DEBUG line with a cue's text is printed.
const { LogUtil } = jest.requireActual<{
  readonly LogUtil: { getLogLevel(): number; setLogLevel(level: number): void };
}>("@amazon-devices/react-native-w3cmedia/dist/LogUtils");

const INFO = 3;

describe("quietPlatformLogs", () => {
  beforeEach(() => LogUtil.setLogLevel(INFO));

  it("turns the media package's logging off in a release build", () => {
    expect(quietPlatformLogs(false)).toBe(true);
    expect(LogUtil.getLogLevel()).toBe(0);
  });

  it("keeps only its errors in a debug build", () => {
    expect(quietPlatformLogs(true)).toBe(true);
    expect(LogUtil.getLogLevel()).toBe(1);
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
      expect(fresh.quietPlatformLogs(false)).toBe(false);
    });
  });
});
