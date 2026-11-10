// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { foldNameAscii } from "../model/nameFold";

/** The ASCII fold of docs/rules-format.md, "String matching"; one implementation, in the model beside the snapshot. */
export function foldAscii(text: string): string {
  return foldNameAscii(text);
}

/**
 * The names of a list of rules, folded once, each remembering the rule it came from: `labels[i]` is the label (a rule's
 * index in its list) of `names[i]`. `contains` folds the probe the same way, so the match is ASCII case-insensitive and
 * exact otherwise.
 */
export class NameSet {
  private readonly byName: ReadonlyMap<string, Int32Array>;

  constructor(names: readonly string[], labels: Int32Array) {
    const building = new Map<string, number[]>();
    for (let index = 0; index < names.length; index++) {
      const folded = foldAscii(names[index]);
      const held = building.get(folded);
      if (held === undefined) {
        building.set(folded, [labels[index]]);
      } else {
        held.push(labels[index]);
      }
    }
    const frozen = new Map<string, Int32Array>();
    for (const [name, indices] of building) {
      frozen.set(name, Int32Array.from(indices));
    }
    this.byName = frozen;
  }

  get isEmpty(): boolean {
    return this.byName.size === 0;
  }

  /** True if some name equals `name` after folding both. */
  contains(name: string): boolean {
    return this.byName.has(foldAscii(name));
  }

  /** The labels (ascending) of the names equal to `name`, or null. */
  indicesOf(name: string): Int32Array | null {
    const held = this.byName.get(foldAscii(name));
    return held === undefined ? null : held;
  }

  /** As `indicesOf` for a `folded` name (already through `foldAscii`): no fold, so no allocation. */
  indicesOfFolded(folded: string): Int32Array | null {
    const held = this.byName.get(folded);
    return held === undefined ? null : held;
  }
}
