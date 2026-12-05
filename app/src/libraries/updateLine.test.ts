import type { MediaServerErrorKind } from "@stationbreak/core";
import { updatedLine, updateFailedLine } from "./updateLine";

const err = (kind: MediaServerErrorKind) => ({ kind, causes: [] }) as never;

describe("the Update library lines (Fire guide_sync_*)", () => {
  it("a network-shaped failure says the server could not be reached, and that nothing changed", () => {
    for (const k of ["DnsFailure", "Timeout", "TlsHandshakeFailed"] as const) {
      expect(updateFailedLine(err(k))).toBe(
        "Couldn’t reach the server. Nothing changed.",
      );
    }
  });

  it("any other failure, and a throw, says the server had a problem", () => {
    for (const why of [err("ServerError"), err("Unknown"), null]) {
      expect(updateFailedLine(why)).toBe(
        "The server had a problem. Nothing changed.",
      );
    }
  });

  it("libraries that are gone say to choose them in Libraries", () => {
    expect(updateFailedLine("gone")).toContain("Choose them in Libraries.");
  });

  it("the finished line has the time in the device's clock", () => {
    const at = new Date(2026, 11, 5, 20, 42).getTime();
    expect(updatedLine(at)).toBe("Updated at 8:42 PM");
  });
});
