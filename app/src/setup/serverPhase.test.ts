// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type { MediaServerError } from "@stationbreak/core";
import { serverAddress } from "@stationbreak/core";
import { BLANK_ADDRESS, displayName, phaseForProbe } from "./serverPhase";
import { copyFor } from "./errorCopy";
import { MEDIA_SERVER_ERROR_KINDS } from "@stationbreak/core";

describe("the server step's phases", () => {
  it("a Test that names no cause says it could not connect (#270)", () => {
    const phase = phaseForProbe({
      ok: false,
      error: { kind: "Unknown", causes: ["unnamed"] },
    });
    expect(JSON.stringify(phase)).toContain("Connection failed");
  });

  it("a found https server is connected", () => {
    expect(
      phaseForProbe({
        ok: true,
        name: "Synthetic",
        version: "12.0.0",
        byFallback: false,
      }),
    ).toMatchObject({ kind: "Connected", acknowledged: false });
  });

  it("plain http that needs a yes asks first, and the ask carries what the yes is for", () => {
    const cleartext = {
      address: serverAddress("Http", "media.example", 8096, "", false),
      label: "http://media.example:8096",
    };
    const phase = phaseForProbe({
      ok: true,
      name: "Synthetic",
      version: "12.0.0",
      byFallback: true,
      cleartext,
    });
    expect(phase).toMatchObject({ kind: "ConfirmCleartext" });
    expect(phase.kind === "ConfirmCleartext" && phase.found.byFallback).toBe(
      true,
    );
  });

  it("an address that does not parse is a message under the field, any other error a panel", () => {
    expect(
      phaseForProbe({
        ok: false,
        error: { kind: "InvalidAddress", causes: [] },
      }).kind,
    ).toBe("InvalidInput");
    expect(
      phaseForProbe({ ok: false, error: { kind: "Timeout", causes: [] } }).kind,
    ).toBe("Failed");
  });

  it("a blank field has Fire's own words", () => {
    expect(BLANK_ADDRESS).toMatchObject({
      copy: {
        message: "Type your server’s address, then choose Test.",
        details: "Address is empty",
      },
    });
  });

  it("collapses whitespace in the server's name and cuts a long one", () => {
    expect(displayName("  My \n Media\tServer ")).toBe("My Media Server");
    expect(displayName("   ")).toBe("your server");
    expect(displayName("x".repeat(100))).toHaveLength(60);
  });
});

describe("the error copy table", () => {
  it("has a sentence and a details line for every kind the client can produce", () => {
    for (const kind of MEDIA_SERVER_ERROR_KINDS) {
      const error = (kind === "UnsupportedVersion"
        ? { kind, causes: [], found: { toString: () => "11.2.0" } }
        : {
            kind,
            causes: [],
            certificate: null,
          }) as unknown as MediaServerError;
      const copy = copyFor(error);
      expect(copy.message).not.toBe("");
      expect(copy.details).not.toBe("");
    }
  });

  it("names the version found and the one needed", () => {
    const copy = copyFor({
      kind: "UnsupportedVersion",
      causes: [],
      found: { toString: () => "11.2.0" },
    } as unknown as MediaServerError);
    expect(copy.message).toBe(
      "This Jellyfin server is version 11.2.0. StationBreak needs 12.0 or newer, so the server needs updating.",
    );
  });

  it("network errors offer Retry then Edit address; a certificate error only Edit address", () => {
    expect(copyFor({ kind: "Timeout", causes: [] })).toMatchObject({
      primary: "Retry",
      secondary: "EditAddress",
    });
    expect(
      copyFor({ kind: "TlsUntrusted", causes: [], certificate: null }),
    ).toMatchObject({ primary: "EditAddress" });
  });
});
