// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { AccessToken, clientIdentity } from "@stationbreak/core";
import { buildAuthHeader } from "../authHeader";

test("all cases", () => {
  const failures: string[] = [];

  interface Field {
    readonly name: string;
    readonly value: string;
  }

  /** The `Name="value"` fields of a header. Every quote inside a value is encoded, so a value never holds one. */
  function fieldsOf(header: string): readonly Field[] {
    const out: Field[] = [];
    const pattern = /([A-Za-z]+)="([^"]*)"/g;
    let match = pattern.exec(header);
    while (match !== null) {
      const name = match[1];
      const value = match[2];
      if (name !== undefined && value !== undefined) out.push({ name, value });
      match = pattern.exec(header);
    }
    return out;
  }

  function decoded(field: Field): string {
    return decodeURIComponent(field.value);
  }

  const identity = clientIdentity(
    "StationBreak",
    'Living Room "TV", lounge\nÅÄÖ',
    "0.1.0",
  );
  const deviceId = "dev-0001";
  const token = new AccessToken("tok-0001");

  const expectedDevice =
    "Living%20Room%20%22TV%22%2C%20lounge%0A%C3%85%C3%84%C3%96";

  {
    const header = buildAuthHeader(identity, deviceId, token);
    if (!header.startsWith('MediaBrowser Client="')) {
      failures.push(
        `with token: header does not start with the client field: ${header}`,
      );
    }
    const fields = fieldsOf(header);
    const names = fields.map((field) => field.name).join(",");
    if (names !== "Client,Device,DeviceId,Version,Token") {
      failures.push(`with token: field names are ${names}`);
    }
    const device = fields.find((field) => field.name === "Device");
    if (device === undefined) {
      failures.push("with token: no Device field");
    } else if (device.value !== expectedDevice) {
      failures.push(`with token: Device is ${device.value}`);
    }
    if (device !== undefined && decoded(device) !== identity.deviceName) {
      failures.push("with token: Device does not decode to the device name");
    }
    if (header.includes("\n"))
      failures.push("with token: header holds a raw newline");
    const tokenField = fields.find((field) => field.name === "Token");
    if (tokenField === undefined) {
      failures.push("with token: no Token field");
    } else if (decoded(tokenField) !== "tok-0001") {
      failures.push(`with token: Token is ${tokenField.value}`);
    }
  }

  {
    const header = buildAuthHeader(identity, deviceId, null);
    const fields = fieldsOf(header);
    if (fields.length !== 4) {
      failures.push(`without token: ${fields.length} fields, expected 4`);
    }
    if (fields.some((field) => field.name === "Token")) {
      failures.push("without token: a Token field is present");
    }
  }

  {
    // A device name that tries to close its quotes and start another field.
    const hostile = clientIdentity(
      "StationBreak",
      'x", Token="injected',
      "0.1.0",
    );
    const header = buildAuthHeader(hostile, deviceId, token);
    const fields = fieldsOf(header);
    const names = fields.map((field) => field.name).join(",");
    if (names !== "Client,Device,DeviceId,Version,Token") {
      failures.push(`hostile device name: field names are ${names}`);
    }
    const tokens = fields.filter((field) => field.name === "Token");
    if (tokens.length !== 1) {
      failures.push(`hostile device name: ${tokens.length} Token fields`);
    } else if (decoded(tokens[0]) !== "tok-0001") {
      failures.push(
        "hostile device name: the Token field is not the real token",
      );
    }
    const device = fields.find((field) => field.name === "Device");
    if (device === undefined || decoded(device) !== 'x", Token="injected') {
      failures.push(
        "hostile device name: the Device field is not the given name",
      );
    }

    const without = fieldsOf(buildAuthHeader(hostile, deviceId, null));
    if (without.some((field) => field.name === "Token")) {
      failures.push(
        "hostile device name without token: a Token field is present",
      );
    }
  }

  {
    // A client name with a comma and a quote cannot add a field either.
    const hostileClient = clientIdentity('a", Device="b', "TV", "1.0.0");
    const fields = fieldsOf(buildAuthHeader(hostileClient, "d-1", null));
    const names = fields.map((field) => field.name).join(",");
    if (names !== "Client,Device,DeviceId,Version") {
      failures.push(`hostile client name: field names are ${names}`);
    }
    const client = fields.find((field) => field.name === "Client");
    if (client === undefined || decoded(client) !== 'a", Device="b') {
      failures.push(
        "hostile client name: the Client field is not the given name",
      );
    }
  }

  expect(failures).toEqual([]);
});
