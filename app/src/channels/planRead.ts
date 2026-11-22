// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { rememberedByScope } from "./choicesWriter";
import { choicesKey } from "./choicesStore";
import type { ViewerChoices } from "./viewerChoices";

/**
 * The choices the plan starts from: what the running app remembers for the account when the device has no store (#121), else
 * what the store holds. The memory counts only while `storeMissing` says so, so it can never beat a real record.
 */
export function planChoices(
  server: string,
  user: string,
  store: { read(server: string, user: string): Promise<ViewerChoices> },
  storeMissing: () => boolean,
): Promise<ViewerChoices> {
  const key = choicesKey(server, user);
  const kept = key === null ? null : rememberedByScope(key, storeMissing);
  return kept === null ? store.read(server, user) : Promise.resolve(kept);
}
