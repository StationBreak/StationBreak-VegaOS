// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { formatClock, type CellDetails } from "./guideDetails";
import type { GuideCell } from "./guideModel";
import { TimeRow } from "./TimeRow";

// The panel's time row (Fire `TimeRow`, GuidePanel.kt). Synthetic slot.

const MIN = 60_000;
const START = Date.UTC(2026, 10, 12, 20, 0, 0);
const cell = (kind: GuideCell["kind"]) =>
  ({ kind, startMs: START, endMs: START + 30 * MIN }) as GuideCell;

function row(
  kind: GuideCell["kind"],
  details: Partial<CellDetails>,
  nowMs = START + 10 * MIN,
): { said: string[]; tree: ReactTestRenderer } {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(
      <TimeRow
        details={
          { time: "the slot", status: "", onAir: true, ...details } as never
        }
        cell={cell(kind)}
        nowMs={nowMs}
        s={(px) => px}
        color="#999"
        strong="#fff"
      />,
    );
  });
  const said = tree.root
    .findAll((n) => (n.type as unknown) === "Text")
    .map((n) => n.children.join(""));
  return { said, tree };
}

describe("TimeRow", () => {
  it("spreads a programme on now as its start, the time left and its end, and says the slot once", () => {
    const { said, tree } = row("programme", {});
    expect(said).toEqual([
      formatClock(START),
      "20 min left",
      formatClock(START + 30 * MIN),
    ]);
    const spoken = tree.root.find(
      (n) => (n.type as unknown) === "View" && n.props.testID === "panel-time",
    );
    expect(spoken.props.accessibilityLabel).toBe("the slot, 20 min left");
  });

  it("gives a break on now its slot and the time left", () => {
    expect(row("break", {}).said).toEqual(["the slot", "20 min left"]);
  });

  it("gives a slate on now its slot and the time left, and no cell the slot alone", () => {
    expect(row("slate", {}).said).toEqual(["the slot", "20 min left"]);
    let tree!: ReactTestRenderer;
    act(() => {
      tree = create(
        <TimeRow
          details={{ time: "the slot", status: "", onAir: true } as never}
          cell={undefined}
          nowMs={START}
          s={(px) => px}
          color="#999"
          strong="#fff"
        />,
      );
    });
    expect(
      tree.root
        .findAll((n) => (n.type as unknown) === "Text")
        .map((n) => n.children.join("")),
    ).toEqual(["the slot"]);
  });

  it("gives anything not on now its slot, then how soon it starts if it is to come", () => {
    const later = { onAir: false, status: "Starts in 5 min" };
    expect(row("programme", later).said).toEqual([
      "the slot",
      "Starts in 5 min",
    ]);
    expect(row("programme", { onAir: false }).said).toEqual(["the slot"]);
  });
});
