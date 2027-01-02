// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React, { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { trace } from "../debugTrace";
import { serverCue } from "../stan/stanCues";
import type { CleartextPending, ProbeOutcome } from "../session";
import { CleartextDialog } from "./CleartextDialog";
import {
  BodyText,
  CoveredContext,
  DetailText,
  NotEncryptedNotice,
  ProblemLine,
  SetupButton,
  SetupField,
  StepHeadline,
  useSetupLayout,
} from "./SetupFrame";
import { SetupSlate } from "./SetupSlate";
import { SPINNER_DELAY_MS, StatusLine } from "./ProgressSpinner";
import {
  BLANK_ADDRESS,
  displayName,
  phaseForProbe,
  type FoundServer,
  type ServerPhase,
} from "./serverPhase";
import { REMOTE_APP_TIP, SERVER_TEXT } from "./setupText";

// The server step (the Fire app's `ServerScreen`): the address, Test, "Found <name>" and Continue. Plain http that needs a yes asks
// first, in the cleartext dialog. The screen opens with the field focused; after that focus follows the phase: Cancel while testing,
// Continue on success, the next step on an error, Test after a Cancel (Fire `FocusFollowsPhase`). A focus target is "preferred" on the
// control that mounts for the phase (`hasTVPreferredFocus`), and a control that was there already is mounted again (a new key) when
// focus must go back to it.

/** What the server step hands on: the typed text (the sign-in probes it again), the server's name, and the viewer's yes if one was needed. */
export interface ConnectedServer {
  readonly address: string;
  readonly name: string;
  readonly cleartext?: CleartextPending;
}

export interface ServerScreenProps {
  /** The credential-free Test (`SessionService.probe`). */
  readonly probe: (typed: string) => Promise<ProbeOutcome>;
  /** The address to start with: the stored one, or what the viewer typed before going to sign-in and back. */
  readonly initialAddress: string | null;
  /** "Step 1 of 3" above the headline: only in a flow started at Welcome. */
  readonly showStep: boolean;
  /** `found`: this screen's Connected phase, for the caller to open it on again. */
  readonly onContinue: (server: ConnectedServer, found: ServerPhase) => void;
  /** A result that is already known (launch routing found the stored server needs its yes again): starts in that phase. */
  readonly initialPhase?: ServerPhase;
}

type FocusTarget = "field" | "test" | null;

export const ServerScreen = ({
  probe,
  initialAddress,
  showStep,
  onContinue,
  initialPhase,
}: ServerScreenProps) => {
  const layout = useSetupLayout();
  const [input, setInput] = useState(initialAddress ?? "");
  const [phase, setPhase] = useState<ServerPhase>(
    initialPhase ?? { kind: "Idle" },
  );
  // Which control takes the focus when it is mounted, and how many times it has been asked to take it again.
  const [target, setTarget] = useState<FocusTarget>(
    initialPhase?.kind === "Connected" ? null : "field",
  );
  const [epoch, setEpoch] = useState(0);
  // A Test that was cancelled, or an edit that came after it, makes its answer stale: dropped.
  const testId = useRef(0);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const refocus = (to: "field" | "test") => {
    setTarget(to);
    setEpoch((n) => n + 1);
  };

  const onInputChange = (text: string) => {
    if (text === input) return;
    testId.current++;
    setInput(text);
    // Another address is another server.
    setPhase({ kind: "Idle" });
  };

  const runTest = () => {
    if (phase.kind === "Testing") return;
    const typed = input.trim();
    if (typed === "") {
      setPhase(BLANK_ADDRESS);
      // The same state again would not move focus, so it is asked for.
      refocus("field");
      return;
    }
    const mine = ++testId.current;
    // From here the phase's own control takes the focus (Cancel, then Continue or the error's step).
    setTarget(null);
    setPhase({ kind: "Testing" });
    trace("server:test");
    probe(typed).then(
      (outcome) => {
        if (!mounted.current || testId.current !== mine) return;
        const next = phaseForProbe(outcome);
        setPhase(next);
        // The field is what to fix (Fire `FocusFollowsPhase`: InvalidInput).
        if (next.kind === "InvalidInput") refocus("field");
      },
      () => {
        if (!mounted.current || testId.current !== mine) return;
        setPhase(
          phaseForProbe({ ok: false, error: { kind: "Unknown", causes: [] } }),
        );
      },
    );
  };

  const cancelTest = () => {
    if (phase.kind !== "Testing") return;
    testId.current++;
    setPhase({ kind: "Idle" });
    refocus("test");
  };

  const editAddress = () => {
    testId.current++;
    setPhase({ kind: "Idle" });
    refocus("field");
  };

  const invalid = phase.kind === "InvalidInput" ? phase : null;
  const covered = phase.kind === "ConfirmCleartext";
  return (
    <View style={styles.screen}>
      <View
        testID="server-behind"
        style={styles.screen}
        aria-hidden={covered}
        importantForAccessibility={covered ? "no-hide-descendants" : "auto"}
      >
        <CoveredContext.Provider value={covered}>
          {/* Fire does not draw Stan under its dialog. */}
          <SetupSlate
            stage="corner"
            cue={covered ? null : serverCue(phase.kind)}
            pinned={
              <StepHeadline
                headline={SERVER_TEXT.headline}
                step={showStep ? 1 : null}
              />
            }
          >
            {/* Fire: once an error is up they give way, as the tube's opening is short. */}
            {phase.kind !== "Failed" && (
              <>
                <BodyText muted>{SERVER_TEXT.help}</BodyText>
                <BodyText muted>{REMOTE_APP_TIP}</BodyText>
              </>
            )}
            <SetupField
              key={`field-${epoch}`}
              label={SERVER_TEXT.addressLabel}
              hint={SERVER_TEXT.addressHint}
              value={input}
              onChangeText={onInputChange}
              onSubmit={runTest}
              keyboardType="url"
              preferred={target === "field"}
              testID="server-address"
              error={invalid?.copy.message}
            />
            {invalid !== null && (
              <ProblemLine
                message={invalid.copy.message}
                testID="server-field-error"
              />
            )}
            <SetupButton
              key={`test-${epoch}`}
              label={SERVER_TEXT.test}
              onPress={runTest}
              disabled={phase.kind === "Testing"}
              preferred={target === "test" && epoch > 0}
              testID="server-test"
            />
            {phase.kind === "Testing" && (
              <>
                <StatusLine
                  text={SERVER_TEXT.testing}
                  delayMs={SPINNER_DELAY_MS}
                />
                <SetupButton
                  label={SERVER_TEXT.cancel}
                  onPress={cancelTest}
                  preferred
                  testID="server-cancel"
                />
              </>
            )}
            {phase.kind === "Connected" && (
              <ConnectedPanel
                found={phase.found}
                acknowledged={phase.acknowledged}
                onContinue={() =>
                  onContinue(
                    {
                      address: input.trim(),
                      name: displayName(phase.found.name),
                      cleartext: phase.acknowledged
                        ? phase.found.cleartext
                        : undefined,
                    },
                    phase,
                  )
                }
              />
            )}
            {phase.kind === "Failed" && (
              <View style={layout.panel} testID="server-error-panel">
                <ProblemLine
                  message={phase.copy.message}
                  details={phase.copy.details}
                />
                <View style={layout.buttonRow}>
                  <ErrorAction
                    action={phase.copy.primary}
                    first
                    onRetry={runTest}
                    onEdit={editAddress}
                  />
                  {phase.copy.secondary !== undefined && (
                    <ErrorAction
                      action={phase.copy.secondary}
                      onRetry={runTest}
                      onEdit={editAddress}
                    />
                  )}
                </View>
              </View>
            )}
          </SetupSlate>
        </CoveredContext.Provider>
      </View>
      {phase.kind === "ConfirmCleartext" && (
        <CleartextDialog
          byFallback={phase.found.byFallback}
          onConfirm={() => {
            // Continue takes the focus: a launch re-ask still has the field as the target.
            setTarget(null);
            setPhase({
              kind: "Connected",
              found: phase.found,
              acknowledged: true,
            });
          }}
          onCancel={() => {
            // Cancelling is Edit address (Fire `onDismissCleartext`): the typed text stays, focus is on Test.
            testId.current++;
            setPhase({ kind: "Idle" });
            refocus("test");
          }}
        />
      )}
    </View>
  );
};

const styles = StyleSheet.create({ screen: { flex: 1 } });

const ConnectedPanel = ({
  found,
  acknowledged,
  onContinue,
}: {
  readonly found: FoundServer;
  readonly acknowledged: boolean;
  readonly onContinue: () => void;
}) => {
  const layout = useSetupLayout();
  return (
    <View style={layout.panel} testID="server-connected">
      <View style={layout.tight}>
        <BodyText>{SERVER_TEXT.found(displayName(found.name))}</BodyText>
        <DetailText>{SERVER_TEXT.foundVersion(found.version)}</DetailText>
        {acknowledged && <NotEncryptedNotice text={SERVER_TEXT.notEncrypted} />}
      </View>
      <SetupButton
        label={SERVER_TEXT.continue}
        onPress={onContinue}
        preferred
        testID="server-continue"
      />
    </View>
  );
};

const ErrorAction = ({
  action,
  first,
  onRetry,
  onEdit,
}: {
  readonly action: "Retry" | "EditAddress";
  readonly first?: boolean;
  readonly onRetry: () => void;
  readonly onEdit: () => void;
}) => (
  <SetupButton
    label={action === "Retry" ? SERVER_TEXT.retry : SERVER_TEXT.editAddress}
    onPress={action === "Retry" ? onRetry : onEdit}
    preferred={first === true}
    testID={action === "Retry" ? "server-retry" : "server-edit-address"}
  />
);
