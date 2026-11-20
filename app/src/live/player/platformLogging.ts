// The Vega media package's own logging, turned off (#88, #149). Its release level is INFO (`W3CMEDIA_LOG_LEVEL`), at which
// `TextTrackImpl` logs a text track's URI and the caption timing (TimeMarchesOnAlgo) logs every rendered cue's text at
// WARN. That is the library's text, which the app never logs (CONVENTIONS.md), so the level is NONE in every build.
//
// The level lives in `LogUtil`, which every new player resets in its constructor (`initializeLogging`), so it is set
// again after each player is made. What the package prints, what the audit covers and the open device check (is this
// the player's own copy of the logger?) are in `w3cmediaLogging.audit.test.ts`. If `LogUtils` cannot be loaded or does
// not take the level, `quietPlatformLogs` says so and the caller shows no subtitle.

/** The part of the package's `LogUtil` used here. */
interface PlatformLogUtil {
  setLogLevel(level: number): void;
  getLogLevel(): number;
}

// The package's `LogLevel` value NONE.
const NONE = 0;

/** Sets the app's copy of the media package's log level to NONE and answers whether it holds (the level read back). Never throws. */
export function quietPlatformLogs(): boolean {
  try {
    const { LogUtil } =
      require("@amazon-devices/react-native-w3cmedia/dist/LogUtils") as {
        readonly LogUtil: PlatformLogUtil;
      };
    LogUtil.setLogLevel(NONE);
    return LogUtil.getLogLevel() === NONE;
  } catch {
    return false;
  }
}
