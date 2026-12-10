// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

/**
 * Whether Pro is on, for the features Fire sells with it (reference `ProEntitlement.pro`, ADR-0032). The Vega app has no purchase, store or
 * entitlement yet, so this is the one place that says no: hours of operation stay inert (no period applies, the stored schedule is kept) and
 * nothing the free Family Mode does changes. When Pro is ported, this becomes the entitlement it reads, and nothing else here moves.
 */
export const PRO_ENTITLED = false;
