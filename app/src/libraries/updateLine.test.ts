import type { MediaServerErrorKind } from "@stationbreak/core";
import { updatedLine, updateFailedLine } from "./updateLine";

const err = (kind: MediaServerErrorKind) => ({ kind, causes: [] }) as never;

describe("the Update library lines (Fire guide_sync_*)", () => {
  it("a network-shaped failure says the server could not be reached, and that nothing changed", () => {
    for (const k of ["DnsFailure", "Timeout", "NotTls"] as const) {
      expect(updateFailedLine(err(k))).toBe(
        "Couldn’t reach the server. Nothing changed.",
      );
    }
  });

  it("a refused sign-in says it expired, as the Fire's classification does (unauthorized too)", () => {
    for (const k of [
      "SessionExpired",
      "ServerMismatch",
      "HttpUnauthorized",
    ] as const) {
      expect(updateFailedLine(err(k))).toBe(
        "Sign-in expired. Nothing changed.",
      );
    }
  });

  it("any other failure (forbidden, not found, an old server, a redirect), and a throw, says the server had a problem; no raw text anywhere", () => {
    for (const why of [
      err("ServerError"),
      err("Unknown"),
      err("HttpForbidden"),
      err("NotFound"),
      err("UnsupportedVersion"),
      err("NotJellyfin"),
      err("Redirected"),
      null,
    ]) {
      expect(updateFailedLine(why)).toBe(
        "The server had a problem. Nothing changed.",
      );
    }
  });

  it("libraries that are gone say to choose them in Libraries", () => {
    expect(updateFailedLine("selectionGone")).toContain(
      "Choose them in Libraries.",
    );
  });

  it("an empty listing says the server sent something unreadable, as the Fire's Suspect does", () => {
    expect(updateFailedLine("noneListed")).toBe(
      "The server sent something StationBreak couldn’t read. Nothing changed.",
    );
  });

  it("the finished line has the time in the device's clock", () => {
    const at = new Date(2026, 11, 5, 20, 42).getTime();
    expect(updatedLine(at)).toBe("Updated at 8:42 PM");
  });
});
