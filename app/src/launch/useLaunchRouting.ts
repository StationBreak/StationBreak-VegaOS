// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { useCallback, useEffect, useRef, useState } from "react";
import type { MediaServerError, Session } from "@stationbreak/core";
import { trace } from "../debugTrace";
import type { StoredSelection } from "../libraries";
import type { LibrarySelectionSetting } from "../libraries/librarySelection";
import { watchSessions, type SessionHolder } from "../session";
import type { SessionService } from "../session/sessionService";
import {
  routeLaunch,
  RESTORING,
  type LaunchStep,
  type Screen,
} from "./launchRouting";

/**
 * The launch's I/O around `routeLaunch`: restores the stored session when the App mounts, follows the holder (a session starts the
 * lineup, a cleared holder is sign-in), reads the stored library choice, and owns the screen and the sign-in's address and notice.
 * `begin` builds and shows the lineup for a held session and the libraries chosen for it; it is read afresh on every call.
 * `stopWatchdog` ends the running load's watchdog (the App's).
 */
export function useLaunchRouting(deps: {
  readonly service: SessionService;
  readonly holder: SessionHolder;
  readonly selection: LibrarySelectionSetting;
  readonly begin: (session: Session, ids: ReadonlySet<string>) => void;
  readonly stopWatchdog: () => void;
}) {
  const { service, holder, selection, stopWatchdog } = deps;
  // A launch first tries the stored session; sign-in shows only once that has settled without one.
  const [screen, setScreen] = useState<Screen>(RESTORING);
  // The committed screen, for answers that arrive later (set after the render, and at once by `showNow`).
  const screenNow = useRef<Screen>(screen);
  screenNow.current = screen;
  const showNow = useCallback((next: Screen) => {
    // The ref is set now, not at the next render: a sign-out's answer may come before it.
    screenNow.current = next;
    setScreen(next);
  }, []);
  const mounted = useRef(true);
  const restoreId = useRef(0);
  // A load that was started and then walked away from (sign-out, Back) must not land on a later screen.
  const loadId = useRef(0);
  // A live sign-out is waiting for the server (`signOutLive`): the holder's clearing does not leave the live screen yet.
  const signOutHeld = useRef(false);
  // The last signed-in server's address, for the sign-in field, and the one line why a stored session was refused.
  const [rememberedAddress, setRememberedAddress] = useState<string | null>(
    null,
  );
  const [signInNotice, setNotice] = useState<string | null>(null);
  // Which event owns the sign-in notice: moved by every change of it (`showNotice`) and by every server sign-out (`leave`), so a late answer of
  // an older sign-out never lands on a notice, a screen or a server that came after it.
  const noticeId = useRef(0);
  const showNotice = useCallback((text: string | null) => {
    noticeId.current++;
    setNotice(text);
  }, []);
  const beginNow = useRef(deps.begin);
  beginNow.current = deps.begin;

  const apply = useCallback(
    (step: LaunchStep) => {
      if (step.notice !== undefined) showNotice(step.notice);
      if (step.screen !== undefined) setScreen(step.screen);
    },
    [showNotice],
  );

  // Reads the stored choice for `session` and goes on with it: the lineup, the picker, or the unreadable card. Signed out, or another
  // session, while it was read: nothing to start.
  const readSelection = useCallback(
    (session: Session) => {
      const route = (stored: StoredSelection) => {
        if (!mounted.current || holder.current() !== session) return;
        trace("selection", stored.kind);
        const step = routeLaunch(screenNow.current, {
          kind: "selectionRead",
          stored,
        });
        if (step.begin !== undefined) beginNow.current(session, step.begin);
        else apply(step);
      };
      selection.load(session.server.id.value, session.userId.value).then(
        route,
        // A read that rejects is a read that failed: never the picker with wide defaults over a choice it could not read.
        () => route({ kind: "unreadable" }),
      );
    },
    [holder, selection, apply],
  );

  // The screen is "Checking your server…" until the restore settles. A held session reaches `watchSessions` below, which starts the
  // load; anything else shows sign-in (with the server's address filled in, and why if the session was refused) or the unavailable
  // screen, but only if this mount and this restore are still the current ones and nothing has moved the screen on.
  const restore = useCallback(() => {
    const mine = ++restoreId.current;
    const current = () => mounted.current && restoreId.current === mine;
    service
      .restore()
      .then((result) => {
        if (result.kind === "held" || !current()) return;
        // Read with the result, so sign-in opens with it already in the field.
        if (result.kind !== "unavailable") setRememberedAddress(result.address);
        apply(routeLaunch(screenNow.current, { kind: "restored", result }));
      })
      .catch(() => {
        // `restore` never rejects; if something does, the launch is never left on "Checking your server…".
        if (current()) {
          apply(routeLaunch(screenNow.current, { kind: "restoreFailed" }));
        }
      });
  }, [service, apply]);

  useEffect(() => {
    mounted.current = true;
    // Undoes a `close` from a cleanup that was followed by a mount with this same service (Fast Refresh, StrictMode).
    service.reopen();
    restore();
    return () => {
      mounted.current = false;
      stopWatchdog();
      // Signs out, and a sign-in that answers after this is revoked, not held. A load still running sees `current()`
      // turn false (it checks `mounted`) and sends nothing more.
      service.close();
    };
  }, [service, restore, stopWatchdog]);

  // A session appearing starts the server load; sign-out (or an expired token) returns to the sign-in screen. Only the
  // current sign-in attempt can put a session in the holder (`SessionService`), so none reaches it from an attempt the
  // user has left.
  useEffect(
    () =>
      watchSessions(holder, service, {
        wanted: () => mounted.current,
        onSession: (session) => {
          showNotice(null);
          // The sign-in just stored the address; the field shows it after a sign-out.
          service.storedAddress().then(
            (stored) => {
              if (mounted.current && stored !== null)
                setRememberedAddress(stored);
            },
            () => undefined,
          );
          // The viewer's stored library choice decides what loads: none stored shows the picker (the Fire app's Libraries screen).
          readSelection(session);
        },
        onCleared: () => {
          stopWatchdog();
          if (!mounted.current) return;
          // A live sign-out keeps the live screen (and its question) until the server answers: `signOutLive`.
          if (signOutHeld.current) return;
          // Stops a running load: it asks `current()` before its next request.
          loadId.current++;
          const step = routeLaunch(screenNow.current, { kind: "cleared" });
          if (step.screen !== undefined) showNow(step.screen);
        },
      }),
    [holder, service, showNotice, readSelection, stopWatchdog, showNow],
  );

  // Checking the stored server again (Retry on the unavailable screen, or on a gated card with no session).
  const retryRestore = useCallback(() => {
    setScreen(RESTORING);
    restore();
  }, [restore]);

  // Change server: sign-in at the server step, with the stored address already in the field.
  const changeServer = useCallback(() => {
    service.storedAddress().then(
      (stored) => {
        if (!mounted.current) return;
        setRememberedAddress(stored);
        apply(routeLaunch(screenNow.current, { kind: "changeServer" }));
      },
      () => undefined,
    );
  }, [service, apply]);

  // The held session was refused (a listing said so): signed out, and sign-in says why. The one sign-out of the two library screens.
  const refuse = useCallback(
    (error: MediaServerError) => {
      const step = routeLaunch(screenNow.current, {
        kind: "sessionLost",
        error,
      });
      if (step.notice !== undefined) showNotice(step.notice);
      service.signOut();
      if (step.screen !== undefined) setScreen(step.screen);
    },
    [service, showNotice],
  );

  return {
    screen,
    setScreen,
    screenNow,
    showNow,
    mounted,
    loadId,
    signOutHeld,
    rememberedAddress,
    signInNotice,
    setNotice,
    noticeId,
    showNotice,
    readSelection,
    retryRestore,
    changeServer,
    refuse,
  };
}
