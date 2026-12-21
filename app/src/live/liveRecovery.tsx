import React from "react";
import type { ErrorUtils } from "react-native";
import { errorClass, trace } from "../debugTrace";
import { StationCard } from "./StationCard";
import { STARTING_SPEC } from "./stationCards";

// Fire's `LiveChannel.recoverFrom` (v1.0.0, LiveChannel.kt:632-654): an unexpected exception does not end the screen. It is logged by
// class name only (never a message, which may hold an id), the stand-by card goes up, and after `LiveTimings.crashBackoff` (5 s, every
// time: Fire has no limit and no growth) a fresh sitting starts from the clock. Here the sitting is the live screen: it is unmounted for
// the backoff and mounted again, which tunes from the clock and the last channel. Fire shows the channel's card when one was chosen; the
// boundary cannot know it, so it shows the card Fire shows when none was (`startingSpec`).

/** Fire's `LiveTimings.crashBackoff`. */
export const CRASH_BACKOFF_MS = 5000;

/** Hands an error that no React boundary sees (a promise's handler, a timer, an event) to the nearest `LiveRecovery`. */
const CrashContext = React.createContext<((error: unknown) => void) | null>(
  null,
);

/** The live screen's way into the recovery. Outside a `LiveRecovery` it rethrows, as before. */
export function useLiveCrash(): (error: unknown) => void {
  const report = React.useContext(CrashContext);
  return (
    report ??
    ((error) => {
      throw error;
    })
  );
}

interface State {
  /** Counts the mounts: a new key remounts the live screen. */
  readonly run: number;
  readonly down: boolean;
}

export class LiveRecovery extends React.Component<
  { readonly children: React.ReactNode },
  State
> {
  state: State = { run: 0, down: false };
  private timer: ReturnType<typeof setTimeout> | null = null;
  private restoreHandler: (() => void) | null = null;

  static getDerivedStateFromError(): Partial<State> {
    return { down: true };
  }

  componentDidCatch(error: unknown): void {
    this.fail(error);
  }

  /** Logs once and arms the backoff; an error while the card is already up is the same failure. */
  private fail = (error: unknown): void => {
    if (this.timer !== null) return;
    trace("live:crash", errorClass(error));
    this.setState({ down: true });
    this.timer = setTimeout(() => {
      this.timer = null;
      this.setState((s) => ({ run: s.run + 1, down: false }));
    }, CRASH_BACKOFF_MS);
  };

  componentDidMount(): void {
    // Fatal JS errors (a timer or event handler that throws) would end the app: while this screen is up they recover as a render error
    // does. Anything else, and every error while no live screen is mounted, goes to the handler that was there before.
    const utils = (globalThis as { ErrorUtils?: ErrorUtils }).ErrorUtils;
    if (utils === undefined) return;
    const previous = utils.getGlobalHandler();
    const ours = (error: unknown, isFatal?: boolean): void => {
      if (isFatal === true) this.fail(error);
      else previous(error, isFatal);
    };
    utils.setGlobalHandler(ours);
    this.restoreHandler = () => {
      if (utils.getGlobalHandler() === ours) utils.setGlobalHandler(previous);
    };
  }

  componentWillUnmount(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.restoreHandler?.();
  }

  render(): React.ReactNode {
    if (this.state.down) {
      return <StationCard spec={STARTING_SPEC} bannerShown={false} />;
    }
    return (
      <CrashContext.Provider value={this.fail} key={this.state.run}>
        {this.props.children}
      </CrashContext.Provider>
    );
  }
}
