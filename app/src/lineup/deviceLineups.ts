// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { PersistedDays } from "@stationbreak/core";
import { createLogoStore, type LogoStore } from "../guide/logoStore";
import { slottedFileKeyValueStore } from "../kids/slottedFileStore";
import { DATA_DIR, findFilePort } from "../platform/filePort";
import { LineupFileStore } from "./lineupFileStore";
import { LineupKeeper } from "./lineupKeeper";
import { APP_VERSION } from "../session/client";
import { DayKeeper, traceDays } from "./dayKeeper";
import { memoryStore, RepairKeeper } from "./repairKeeper";
import { SnapshotKeeper } from "./snapshotKeeper";

// Where the planned lineup is kept on this device: files, always (the lineup is about a megabyte at most, and the device store may
// be AsyncStorage on one run and files on the next: kids/slottedFileStore.ts), under the app's data directory. A device whose file
// system package cannot be loaded keeps none, and every start plans from nothing as it did before the lineup was stored.

let kept: LineupKeeper | null | undefined;
let keptSnapshots: SnapshotKeeper | null | undefined;
let keptDays: { store: DayKeeper; days: PersistedDays } | null | undefined;
let keptLogos: LogoStore | null | undefined;
let keptRepairs: RepairKeeper | undefined;

/** The device's lineup keeper, made on first use, or null when the device has no file system. */
export function deviceLineups(): LineupKeeper | null {
  if (kept !== undefined) return kept;
  const files = findFilePort();
  kept =
    files === null
      ? null
      : new LineupKeeper(new LineupFileStore(slottedFileKeyValueStore(files)));
  return kept;
}

/** The device's library snapshot keeper (lineup/snapshotKeeper.ts), in files like the lineup, or null when the device has no file system. */
export function deviceSnapshots(): SnapshotKeeper | null {
  if (keptSnapshots !== undefined) return keptSnapshots;
  const files = findFilePort();
  keptSnapshots =
    files === null ? null : new SnapshotKeeper(slottedFileKeyValueStore(files));
  return keptSnapshots;
}

/** The device's guide logos (guide/logoStore.ts), in files like the lineup, or null when the device has no file system. */
export function deviceLogos(): LogoStore | null {
  if (keptLogos !== undefined) return keptLogos;
  const files = findFilePort();
  keptLogos =
    files === null
      ? null
      : createLogoStore(
          slottedFileKeyValueStore(files),
          undefined,
          // A slot file is `<key>.ks0` or `.ks1`; the store takes only the logo keys from these.
          async () =>
            ((await files.list?.(DATA_DIR)) ?? []).map((entry) =>
              entry.slice(entry.lastIndexOf("/") + 1).replace(/\.ks[01]$/, ""),
            ),
        );
  return keptLogos;
}

function dayKeeperOnDevice() {
  if (keptDays !== undefined) return keptDays;
  const files = findFilePort();
  if (files === null) {
    keptDays = null;
  } else {
    const store = new DayKeeper(slottedFileKeyValueStore(files));
    keptDays = {
      store,
      days: new PersistedDays(store, APP_VERSION, traceDays),
    };
  }
  return keptDays;
}

/** The device's built days (lineup/dayKeeper.ts, Fire's `PersistedDays`), in files like the lineup, or null when the device has no file system. */
export function deviceDays(): PersistedDays | null {
  return dayKeeperOnDevice()?.days ?? null;
}

/** The repaired days (lineup/repairKeeper.ts), in files like the lineup, or for this run only with no file system. */
export function deviceRepairs(): RepairKeeper {
  if (keptRepairs !== undefined) return keptRepairs;
  const files = findFilePort();
  keptRepairs = new RepairKeeper(
    files === null ? memoryStore() : slottedFileKeyValueStore(files),
  );
  return keptRepairs;
}

/**
 * What a sign-out clears of what is kept for the next start: the snapshot, the built days that were made from it (Fire's
 * `AccountCaches`: the library cache and the day store are cleared together) and the guide's logos. Null when the device keeps none.
 */
export function deviceLibraryCache(): { clear(): Promise<unknown> } | null {
  const snapshots = deviceSnapshots();
  const days = dayKeeperOnDevice();
  const logos = deviceLogos();
  if (snapshots === null && days === null && logos === null) return null;
  return {
    clear: () =>
      Promise.all([
        snapshots?.clear(),
        days?.store.clear(),
        logos?.clear(),
        deviceRepairs().write(null),
      ]),
  };
}

/**
 * Reset channels on a run that cannot write a stored lineup. With none kept on the device, the v1 choices are what the viewer
 * chose, and they are forgotten. With one kept, the reset is refused (false), as Fire refuses it for a lineup it cannot write:
 * deleting the file would lose the viewer's own channels.
 */
export function forgetViewerState(
  forgetChoices: () => Promise<boolean>,
  lineups: object | null,
): Promise<boolean> {
  return lineups === null ? forgetChoices() : Promise.resolve(false);
}
