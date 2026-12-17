// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { CanonicalId, ScheduleItem } from "../../model/types";
import { isAirable, type SchedulerSettings } from "../../model/schedule";
import { fnv1a64 } from "../../primitives/fnv1a64";
import { splitmix64 } from "../../primitives/splitmix64";
import { seedN } from "../../scheduler/epochs";

const ASCII = new TextEncoder();

/**
 * The deterministic stand-in for a block that cannot play (the reference's `StandIn.kt`, spec 14, ADR-0017). It is
 * client-local player behaviour, not part of the rules format: the same settings, day [n], block start, pool and
 * [exclude] set give the same pick.
 *
 * Items to fill [lengthMs] from [pool] for the block starting at [blockStartMs], never an id in [exclude], airable
 * items only. Each is keyed `splitmix64(base xor fnv1a64(id))` with `base = splitmix64(seedN(seed, n) + blockStartMs)`
 * (mod 2^64), and taken in `(key, id)` order until their runtimes sum to at least [lengthMs]. A pool that runs out
 * first gives what it has.
 */
export function pickStandIns(
  settings: SchedulerSettings,
  n: bigint,
  pool: readonly ScheduleItem[],
  blockStartMs: bigint,
  lengthMs: bigint,
  exclude: ReadonlySet<CanonicalId>,
): ScheduleItem[] {
  const base = splitmix64(
    BigInt.asUintN(
      64,
      seedN(settings.seed, n) + BigInt.asUintN(64, blockStartMs),
    ),
  );
  const keyed = pool
    .filter(
      (item) =>
        !exclude.has(item.id) && isAirable(settings, item.runtimeMs, item.kind),
    )
    .map((item) => ({
      key: splitmix64(base ^ fnv1a64(ASCII.encode(item.id))),
      item,
    }));
  // Keys are unsigned 64-bit; a tie goes to the smaller id (code-unit order, as Kotlin's String.compareTo).
  keyed.sort((a, b) =>
    a.key !== b.key ? (a.key < b.key ? -1 : 1) : a.item.id < b.item.id ? -1 : 1,
  );
  const picked: ScheduleItem[] = [];
  let covered = 0n;
  for (const { item } of keyed) {
    if (covered >= lengthMs) break;
    picked.push(item);
    covered += item.runtimeMs;
  }
  return picked;
}
