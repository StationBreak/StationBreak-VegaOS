// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { useCallback, useMemo, useState } from "react";
import type { KidsCap, KidsLock, KidsLockStatus } from "@stationbreak/core";
import type { FamilyIntent, FamilyView } from "../live/settingsSheet";
import type { PadAnswer, PinPurpose, PinSubmit } from "./pinPad";
import { submitPin } from "./pinPadSubmit";
import type { PinRecovery, PinRecoveryRun } from "./pinRecovery";

// Family Mode's rows and PIN pad, wired to the lock: what the Settings sheet shows (`family`), what its keys ask (`onFamily`) and the pad
// they open (`pinPad`). Pure over a `KidsLock`, so it is tested with a fake one. Nothing here logs.

/** What the Settings sheet shows for the lock: ALWAYS a view, never absent (absent means no lock). Unread is the narrowest lock, unknown. */
export function familyViewOf(status: KidsLockStatus): FamilyView {
  if (status.kind !== "known") {
    return { known: false, enabled: true, pinSet: false, cap: "kids" };
  }
  const state = status.state;
  return {
    known: true,
    enabled: state.enabled,
    pinSet: state.pinSet,
    cap: state.cap,
    offAir: state.offAir,
  };
}

/** The pad being asked for, and the cap a `cap` pad is for. */
export interface PinRequest {
  readonly purpose: PinPurpose;
  readonly cap: KidsCap | null;
}

/** What the live screen needs to draw the pad. */
export interface PinPadHost {
  readonly request: PinRequest | null;
  readonly submit: (request: PinSubmit) => Promise<PadAnswer>;
  /** Starts the reset of a forgotten PIN; none (no Forgot PIN? key) when the app has no server to ask. */
  readonly recover?: (onStep: (step: PinRecovery) => void) => PinRecoveryRun;
  readonly onClose: () => void;
}

export interface FamilyMode {
  readonly family: FamilyView;
  readonly onFamily: (intent: FamilyIntent) => void;
  readonly pinPad: PinPadHost;
}

// DRAFT copy for Phil (no Fire equivalent): said over live TV when a key on the sheet did not take.
export const TURN_ON_FAILED = "Couldn't turn on Family Mode. Try again.";
export const CAP_FAILED = "Couldn't change the cap. Try again.";

const NO_NOTICE = (): void => undefined;

export function useFamilyMode(
  lock: KidsLock,
  status: KidsLockStatus,
  notify: (text: string) => void = NO_NOTICE,
  recover?: PinPadHost["recover"],
): FamilyMode {
  const [request, setRequest] = useState<PinRequest | null>(null);
  const family = useMemo(() => familyViewOf(status), [status]);
  const onFamily = useCallback(
    (intent: FamilyIntent) => {
      // One pad at a time.
      const open = (purpose: PinPurpose, cap: KidsCap | null) =>
        setRequest((now) => now ?? { purpose, cap });
      switch (intent.kind) {
        case "turnOn":
          // `enable` is true only when the lock is on afterwards; false or a throw is said, never taken for success.
          lock.enable().then(
            (on) => {
              if (!on) notify(TURN_ON_FAILED);
            },
            () => notify(TURN_ON_FAILED),
          );
          return;
        case "pin":
          open(intent.purpose, null);
          return;
        case "capWithPin":
          open("cap", intent.cap);
          return;
        case "cap": {
          // The key was pressed with the mode off, which is the one case a cap changes with no PIN. The mode may have turned on since: the lock is read
          // again as this answers, and a cap asked while it is on (or unread) goes through the PIN pad, so a wrong PIN is never counted by a key press.
          // That is the last PUBLISHED status, not the queue: an enable still waiting turns the mode on before this runs, and the lock answers
          // `needsPin` (not counted, nothing written) when it finds it on. Then the PIN pad is asked for, as for any cap with the mode on.
          const now = lock.status();
          if (now.kind === "known" && !now.state.enabled) {
            lock.setCap(intent.cap, null).then(
              (result) => {
                switch (result.kind) {
                  case "ok":
                    return;
                  case "needsPin":
                    open("cap", intent.cap);
                    return;
                  case "wrong":
                  case "lockedOut":
                  case "noPin":
                  case "unavailable":
                    notify(CAP_FAILED);
                    return;
                  default: {
                    const exhaustive: never = result;
                    void exhaustive;
                    notify(CAP_FAILED);
                  }
                }
              },
              () => notify(CAP_FAILED),
            );
          } else {
            open("cap", intent.cap);
          }
          return;
        }
        default: {
          const exhaustive: never = intent;
          void exhaustive;
        }
      }
    },
    [lock, notify],
  );
  const submit = useCallback((r: PinSubmit) => submitPin(lock, r), [lock]);
  const onClose = useCallback(() => setRequest(null), []);
  const pinPad = useMemo(
    () => ({ request, submit, recover, onClose }),
    [request, submit, recover, onClose],
  );
  return { family, onFamily, pinPad };
}
