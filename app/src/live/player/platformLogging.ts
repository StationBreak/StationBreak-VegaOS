// The Vega media package's own logging, turned down (#88, #149). Its release level is INFO (`W3CMEDIA_LOG_LEVEL`), at
// which `TextTrackImpl` logs a text track's URI and the caption timing (TimeMarchesOnAlgo) logs every rendered cue with
// its text at WARN; at DEBUG more cue lines follow (VTTCue, TextTrackCueListImpl), and a debug build starts at DEBUG. None of the values its ERROR lines print was found to
// carry a URL or cue text (w3cmediaLogging.audit.test.ts), so ERROR is the most it may keep. That is the library's text, which the app never logs (CONVENTIONS.md). Its level lives in `LogUtil`, which every
// new player resets in its constructor (`initializeLogging`), so it is set again after each player is made.
//
// `dist/LogUtils` is not in the package's index, but it is one of the system modules the OS bundle provides
// (SystemModules/amzn__react-native-w3cmedia-2.modules.txt), so this is the instance the package itself uses. If it
// cannot be loaded or does not take the level, `quietPlatformLogs` says so and the caller shows no subtitle.

/** The part of the package's `LogUtil` used here. */
interface PlatformLogUtil {
  setLogLevel(level: number): void;
  getLogLevel(): number;
}

// The package's `LogLevel` values: NONE 0, ERROR 1 (WARN is 2).
const NONE = 0;
const ERROR = 1;

/**
 * Sets the media package's log level to NONE in release builds and ERROR in debug builds, and answers whether it holds
 * (at most ERROR, so no line with a URI or cue text is printed). Never throws.
 */
export function quietPlatformLogs(debugBuild: boolean = __DEV__): boolean {
  try {
    const { LogUtil } =
      require("@amazon-devices/react-native-w3cmedia/dist/LogUtils") as {
        readonly LogUtil: PlatformLogUtil;
      };
    LogUtil.setLogLevel(debugBuild ? ERROR : NONE);
    return LogUtil.getLogLevel() <= ERROR;
  } catch {
    return false;
  }
}
