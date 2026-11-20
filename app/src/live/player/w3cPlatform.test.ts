// A stand-in for the media package's VideoPlayer, whose real constructor resets the package's log level to its compile-time
// INFO (`MediaPlayer` calls `initializeLogging()`); the real `LogUtil` is used, so what is left set is what the package
// would print. All data is synthetic.
jest.mock(
  "@amazon-devices/react-native-w3cmedia",
  () => ({
    VideoPlayer: class {
      constructor() {
        const { LogUtil } = jest.requireActual<{
          readonly LogUtil: { setLogLevel(level: number): void };
        }>("@amazon-devices/react-native-w3cmedia/dist/LogUtils");
        LogUtil.setLogLevel(3);
      }
    },
    W3CLibPolyfill: { install: jest.fn() },
  }),
  { virtual: true },
);
jest.mock("./shakaEngine", () => ({ createShakaEngine: jest.fn() }));

import { w3cPlatform } from "./w3cPlatform";

const { LogUtil } = jest.requireActual<{
  readonly LogUtil: { getLogLevel(): number; setLogLevel(level: number): void };
}>("@amazon-devices/react-native-w3cmedia/dist/LogUtils");

const ERROR = 1;

describe("w3cPlatform.createPlayer", () => {
  beforeEach(() => LogUtil.setLogLevel(3));

  it("leaves the media package's logging at ERROR or lower once the player is made (#149)", () => {
    w3cPlatform.createPlayer();
    expect(LogUtil.getLogLevel()).toBeLessThanOrEqual(ERROR);
  });

  it("does it again for every player, since each constructor resets the level", () => {
    w3cPlatform.createPlayer();
    w3cPlatform.createPlayer();
    expect(LogUtil.getLogLevel()).toBeLessThanOrEqual(ERROR);
  });
});
