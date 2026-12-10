// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import {
  decodeHours,
  type HoursSchedule,
  type KeyValuePort,
} from "@stationbreak/core";

/** The key this TV's hours schedule is kept under: its own record in the lock's two-slot file store, never sent anywhere (reference `DataStoreHoursStore`). */
export const HOURS_KEY = "hours-schedule";

/**
 * This TV's stored schedule. Absent, damaged or unreadable is no schedule, so a bad or missing file can only ever mean no hours (reference: the
 * file is left alone until the viewer saves). Never rejects.
 */
export async function loadHours(store: KeyValuePort): Promise<HoursSchedule> {
  try {
    return decodeHours(await store.getItem(HOURS_KEY));
  } catch {
    return [];
  }
}
