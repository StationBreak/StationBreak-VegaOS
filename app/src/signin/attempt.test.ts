import { serverAddress } from "@stationbreak/core";
import type { CleartextPending } from "../session/sessionService";
import { NOT_KEPT, notKeptLine } from "./attempt";

describe("notKeptLine", () => {
  const at = (
    host: string,
    viaFallback = false,
    scheme: "Http" | "Https" = "Http",
  ) => {
    const address = serverAddress(scheme, host, 8096, "", viaFallback);
    return { address, label: `x://${host}` } as CleartextPending;
  };

  it("is on the question for a public http host and for a bare host tried over http (the sign-in is not stored)", () => {
    expect(notKeptLine(at("media.example"))).toBe(NOT_KEPT);
    expect(notKeptLine(at("192.168.1.20", true))).toBe(NOT_KEPT);
    expect(notKeptLine(at("nas", true))).toBe(NOT_KEPT);
  });

  it("is absent where there is no question, and where the address is stored", () => {
    // No pending yes: https, or a private http address typed with its scheme, never asks.
    expect(notKeptLine(undefined)).toBeNull();
    // Guard tests: the service never asks for a yes on a kept address today. Were one ever asked, the line must not appear.
    expect(notKeptLine(at("192.168.1.20"))).toBeNull();
    expect(notKeptLine(at("media.example", false, "Https"))).toBeNull();
  });

  it("is short enough for one line of the prompt", () => {
    expect(NOT_KEPT.length).toBeLessThan(80);
  });
});
