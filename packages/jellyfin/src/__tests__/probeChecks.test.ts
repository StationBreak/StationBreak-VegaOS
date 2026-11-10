// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type { ServerInfo, ServerResult } from "@stationbreak/core";
import { PROBE_MAX_BODY_BYTES, checkProbeBody } from "../probeChecks";

test("all cases", () => {
  const failures: string[] = [];

  const ID = "a1b2c3d4e5f60718293a4b5c6d7e8f90";

  function base(): Record<string, unknown> {
    return {
      ServerName: "Home",
      Version: "12.0.0",
      Id: ID,
      ProductName: "Jellyfin Server",
      StartupWizardCompleted: true,
    };
  }

  function body(
    overrides: Readonly<Record<string, unknown>> = {},
    omit: readonly string[] = [],
  ): string {
    const record: Record<string, unknown> = { ...base(), ...overrides };
    for (const key of omit) delete record[key];
    return JSON.stringify(record);
  }

  function expectNotJellyfin(
    result: ServerResult<ServerInfo>,
    label: string,
  ): void {
    if (result.kind !== "failure") {
      failures.push(`${label}: succeeded, expected NotJellyfin`);
      return;
    }
    if (result.error.kind !== "NotJellyfin") {
      failures.push(`${label}: ${result.error.kind}, expected NotJellyfin`);
    }
  }

  if (PROBE_MAX_BODY_BYTES !== 64 * 1024) {
    failures.push(`PROBE_MAX_BODY_BYTES is ${PROBE_MAX_BODY_BYTES}`);
  }

  {
    const result = checkProbeBody(body());
    if (result.kind !== "ok") {
      failures.push(`good body: ${result.kind}, expected ok`);
    } else {
      if (result.value.name !== "Home") {
        failures.push(`good body: name is ${result.value.name}`);
      }
      if (result.value.id.value !== ID) {
        failures.push(`good body: id is ${result.value.id.value}`);
      }
      if (result.value.version.toString() !== "12.0.0") {
        failures.push(
          `good body: version is ${result.value.version.toString()}`,
        );
      }
    }
  }

  {
    const result = checkProbeBody(body({}, ["SomethingUnknown"]));
    if (result.kind !== "ok") {
      failures.push("unknown key: a body without one is not ok");
    }
  }

  {
    const result = checkProbeBody(body({ Unrelated: "x" }));
    if (result.kind !== "ok") {
      failures.push("extra key: an unknown key made the body fail");
    }
  }

  {
    const result = checkProbeBody(body({ Version: "11.9.9" }));
    if (result.kind !== "failure") {
      failures.push("11.9.9: succeeded, expected UnsupportedVersion");
    } else if (result.error.kind !== "UnsupportedVersion") {
      failures.push(
        `11.9.9: ${result.error.kind}, expected UnsupportedVersion`,
      );
    } else if (result.error.found.toString() !== "11.9.9") {
      failures.push(`11.9.9: found ${result.error.found.toString()}`);
    }
  }

  for (const version of ["12.0.0", "12.1.0", "13.1.2"]) {
    const result = checkProbeBody(body({ Version: version }));
    if (result.kind !== "ok") {
      failures.push(`version ${version}: not ok`);
    } else if (result.value.version.toString() !== version) {
      failures.push(
        `version ${version}: read as ${result.value.version.toString()}`,
      );
    }
  }

  {
    const result = checkProbeBody(body({ StartupWizardCompleted: false }));
    if (result.kind !== "failure") {
      failures.push("wizard false: succeeded, expected ServerNotSetUp");
    } else if (result.error.kind !== "ServerNotSetUp") {
      failures.push(
        `wizard false: ${result.error.kind}, expected ServerNotSetUp`,
      );
    }
  }

  expectNotJellyfin(
    checkProbeBody(body({ ProductName: "Emby Server" })),
    "wrong product",
  );
  expectNotJellyfin(checkProbeBody(body({ ProductName: "" })), "empty product");

  for (const key of [
    "ServerName",
    "Version",
    "Id",
    "ProductName",
    "StartupWizardCompleted",
  ]) {
    expectNotJellyfin(checkProbeBody(body({}, [key])), `missing ${key}`);
  }

  expectNotJellyfin(
    checkProbeBody(body({ ServerName: 42 })),
    "numeric ServerName",
  );
  expectNotJellyfin(checkProbeBody(body({ Version: 12 })), "numeric Version");
  expectNotJellyfin(checkProbeBody(body({ Id: null })), "null Id");
  expectNotJellyfin(
    checkProbeBody(body({ ProductName: true })),
    "boolean ProductName",
  );
  expectNotJellyfin(
    checkProbeBody(body({ StartupWizardCompleted: "true" })),
    "string StartupWizardCompleted",
  );
  expectNotJellyfin(
    checkProbeBody(body({ StartupWizardCompleted: null })),
    "null StartupWizardCompleted",
  );
  expectNotJellyfin(
    checkProbeBody(body({ Version: "not a version" })),
    "junk version",
  );
  expectNotJellyfin(checkProbeBody(body({ Version: "" })), "empty version");
  expectNotJellyfin(checkProbeBody(body({ Id: "" })), "empty id");
  expectNotJellyfin(checkProbeBody(body({ Id: "   " })), "blank id");

  expectNotJellyfin(
    checkProbeBody(JSON.stringify("Jellyfin Server")),
    "a JSON string, not an object",
  );
  expectNotJellyfin(checkProbeBody("[]"), "an array");
  expectNotJellyfin(
    checkProbeBody(JSON.stringify([base()])),
    "an array of one",
  );
  expectNotJellyfin(checkProbeBody("null"), "null");
  expectNotJellyfin(checkProbeBody("42"), "a number");
  expectNotJellyfin(checkProbeBody("not json"), "non-JSON");
  expectNotJellyfin(checkProbeBody(""), "empty body");
  expectNotJellyfin(checkProbeBody("{"), "truncated JSON");

  expect(failures).toEqual([]);

  expectNotJellyfin(
    checkProbeBody(body({ ServerName: "x".repeat(PROBE_MAX_BODY_BYTES) })),
    "a body over the cap",
  );
  const named = (name: string): string => {
    const r = checkProbeBody(body({ ServerName: name }));
    return r.kind === "ok" ? r.value.name : `failure:${r.error.kind}`;
  };
  if (named("Home\u202e\n\u0007Lab") !== "HomeLab") {
    failures.push("control and bidi characters were kept in the name");
  }
  if (named("") !== "Jellyfin server") failures.push("empty name not replaced");
  if (named("\u202e\n") !== "Jellyfin server") {
    failures.push("all-control name not replaced");
  }
  if (named("n".repeat(500)).length !== 128) failures.push("name not capped");

  expect(failures).toEqual([]);
});
