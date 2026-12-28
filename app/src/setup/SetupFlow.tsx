// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { addBackListener } from "../stan/openingGate";
import React, { useEffect, useRef, useState } from "react";
import {
  serverAddressesEqual,
  type MediaServerError,
  type ServerAddress,
} from "@stationbreak/core";
import type { ProbeOutcome } from "../session";
import { SignInScreen, type SignInScreenProps } from "../signin/SignInScreen";
import type { DebugPreset } from "../signin/debugPreset";
import { LaunchChecking, LaunchUnavailable } from "./LaunchScreens";
import { ServerScreen, type ConnectedServer } from "./ServerScreen";
import { phaseForProbe, displayName, type ServerPhase } from "./serverPhase";
import { WelcomeScreen } from "./WelcomeScreen";

// The steps before the library picker, as the Fire app's navigation graph has them (`AppNavHost`): Welcome, then the server step, then
// sign-in. Launch opens Welcome when no server is stored (Back leaves the app); with a stored server it asks that server first (Fire's
// `LaunchRouter.signIn`: a credential-free `connect`), then opens sign-in for it; when it cannot be asked, the "Can't connect to your
// server" screen with Retry and Change server; for a stored http address that needs its yes again, the server step. After a sign-out from the guide, or Change server, it opens the server step with the stored address (`serverScreen`, Fire's `afterSignOut`). "Step n of 3" shows only in a
// flow that was started at Welcome.

/** `launch`: ask the stored server, then sign in. `serverScreen`: open the server step (after a sign-out, or Change server). */
export type SetupStart = "launch" | "serverScreen";

export interface SetupFlowProps extends Pick<
  SignInScreenProps,
  | "onSignIn"
  | "onLeave"
  | "onQuickConnect"
  | "availability"
  | "onDemo"
  | "notice"
> {
  /** The credential-free Test (`SessionService.probe`). */
  readonly probe: (typed: string) => Promise<ProbeOutcome>;
  /** The server step's Continue: keeps the server for the next launch (`SessionService.rememberProbed`). */
  readonly remember: (address: string) => void;
  /** The last chosen server's address, or null when none is stored (then Welcome comes first). */
  readonly initialAddress: string | null;
  readonly start?: SetupStart;
  /** Switch user: the address the signed-out session's yes to plain http was for. That address is not asked about again. */
  readonly accepted?: ServerAddress;
  /** Told whether the flow on screen began at Welcome: the library picker after it shows its step line only then. */
  readonly onFirstRun?: (firstRun: boolean) => void;
  /** Debug builds only: fills the server address and, for that address, the sign-in fields. */
  readonly preset?: DebugPreset | null;
}

type Step =
  | { readonly kind: "checking" }
  | { readonly kind: "welcome" }
  | { readonly kind: "unavailable"; readonly error: MediaServerError }
  | {
      readonly kind: "server";
      readonly firstRun: boolean;
      readonly address: string | null;
      readonly phase?: ServerPhase;
    }
  | {
      readonly kind: "signin";
      readonly firstRun: boolean;
      readonly server: ConnectedServer;
      /** The server step's answer, when sign-in was reached through it: going back shows it again. */
      readonly found?: ServerPhase;
    };

function firstStep(props: SetupFlowProps): Step {
  const { initialAddress, start = "launch" } = props;
  if (initialAddress === null) return { kind: "welcome" };
  if (start === "serverScreen") {
    return { kind: "server", firstRun: false, address: initialAddress };
  }
  return { kind: "checking" };
}

export const SetupFlow = (props: SetupFlowProps) => {
  const { probe, initialAddress, accepted, preset = null, onFirstRun } = props;
  const [step, setStep] = useState<Step>(() => firstStep(props));
  // The notice the viewer has moved on from; a later, different one still shows.
  const [doneNotice, setDoneNotice] = useState<string | null>(null);
  const noticeDone = () => setDoneNotice(props.notice ?? null);
  const stepNow = useRef(step);
  stepNow.current = step;

  const firstRun = "firstRun" in step && step.firstRun;
  useEffect(() => onFirstRun?.(firstRun), [firstRun, onFirstRun]);

  // Launch with a stored server: ask it once, then sign in for it, or say why not. `probe` is read through a
  // ref: the app passes a new function on every draw, and asking again for that would drop the answer on its way.
  const probeRef = useRef(probe);
  probeRef.current = probe;
  useEffect(() => {
    if (step.kind !== "checking" || initialAddress === null) return;
    let live = true;
    const settle = (outcome: ProbeOutcome) => {
      if (!live) return;
      const phase = phaseForProbe(outcome);
      // The yes the viewer just gave, if the server still answers at exactly that address (Fire's hand-off on Switch user).
      const yes =
        phase.kind === "ConfirmCleartext" &&
        accepted !== undefined &&
        phase.found.cleartext !== undefined &&
        serverAddressesEqual(accepted, phase.found.cleartext.address)
          ? phase.found.cleartext
          : undefined;
      if (
        phase.kind === "Connected" ||
        (phase.kind === "ConfirmCleartext" && yes !== undefined)
      ) {
        setStep({
          kind: "signin",
          firstRun: false,
          server: {
            address: initialAddress,
            name: displayName(phase.found.name),
            cleartext: yes,
          },
        });
      } else if (phase.kind === "Failed") {
        setStep({ kind: "unavailable", error: phase.error });
      } else {
        // A stored http address that needs its yes again (Fire's `ConfirmAddress`).
        setStep({
          kind: "server",
          firstRun: false,
          address: initialAddress,
          phase,
        });
      }
    };
    probeRef
      .current(initialAddress)
      .then(settle, () =>
        settle({ ok: false, error: { kind: "Unknown", causes: [] } }),
      );
    return () => {
      live = false;
    };
  }, [step.kind, initialAddress, accepted]);

  // Back from the server step of a flow that began at Welcome returns there; anywhere else the platform's Back applies.
  useEffect(() => {
    const sub = addBackListener(() => {
      const now = stepNow.current;
      if (now.kind === "server" && now.firstRun) {
        setStep({ kind: "welcome" });
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, []);

  switch (step.kind) {
    case "checking":
      return <LaunchChecking />;
    case "unavailable":
      return (
        <LaunchUnavailable
          error={step.error}
          onRetry={() => setStep({ kind: "checking" })}
          onChangeServer={() => {
            noticeDone();
            setStep({
              kind: "server",
              firstRun: false,
              address: initialAddress,
            });
          }}
        />
      );
    case "welcome":
      return (
        <WelcomeScreen
          onGetStarted={() =>
            setStep({
              kind: "server",
              firstRun: true,
              address: preset?.address ?? null,
            })
          }
        />
      );
    case "server":
      return (
        <ServerScreen
          probe={probe}
          initialAddress={step.address}
          initialPhase={step.phase}
          showStep={step.firstRun}
          onContinue={(server, found) => {
            props.remember(server.address);
            setStep({
              kind: "signin",
              firstRun: step.firstRun,
              server,
              found,
            });
          }}
        />
      );
    case "signin":
      return (
        <SignInScreen
          server={step.server}
          onSignIn={props.onSignIn}
          onLeave={props.onLeave}
          onQuickConnect={props.onQuickConnect}
          availability={props.availability}
          onDemo={props.onDemo}
          preset={preset}
          notice={props.notice === doneNotice ? null : props.notice}
          onNoticeDone={noticeDone}
          showStep={step.firstRun}
          onEditAddress={() => {
            noticeDone();
            setStep({
              kind: "server",
              firstRun: step.firstRun,
              address: step.server.address,
              // Fire pops back to the server screen as it was left: "Found <name>" and Continue.
              phase: step.found,
            });
          }}
        />
      );
  }
};
