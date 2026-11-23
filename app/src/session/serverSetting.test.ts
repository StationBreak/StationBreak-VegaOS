import { serverAddress } from "@stationbreak/core";
import type { KeyValueStore } from "../storage/deviceStore";
import { ServerSetting } from "./serverSetting";

const KEY = "stationbreak.server.v1";

class Kv implements KeyValueStore {
  readonly values = new Map<string, string>();
  failGet = false;
  failSet = false;
  async getItem(key: string) {
    if (this.failGet) throw new Error("get");
    return this.values.get(key) ?? null;
  }
  async setItem(key: string, value: string) {
    if (this.failSet) throw new Error("set");
    this.values.set(key, value);
  }
  async removeItem(key: string) {
    this.values.delete(key);
  }
}

describe("the server address setting", () => {
  it("keeps an address and reads it back, and holds nothing but the address", async () => {
    const kv = new Kv();
    const setting = new ServerSetting(kv);
    await setting.save(serverAddress("Https", "media.example", 8920, "/jf"));
    const text = kv.values.get(KEY) ?? "";
    expect(Object.keys(JSON.parse(text) as object).sort()).toEqual([
      "address",
      "v",
    ]);
    const back = await setting.load();
    expect(back?.scheme).toBe("Https");
    expect(back?.host).toBe("media.example");
    expect(back?.port).toBe(8920);
    expect(back?.subpath).toBe("/jf");
  });

  it("saveIfChanged writes nothing when the address is already stored, and writes when it differs", async () => {
    const kv = new Kv();
    const set = jest.spyOn(kv, "setItem");
    const setting = new ServerSetting(kv);
    const a = serverAddress("Https", "media.example", 443);
    await setting.saveIfChanged(a);
    await setting.saveIfChanged(serverAddress("Https", "media.example", 443));
    expect(set).toHaveBeenCalledTimes(1);
    await setting.saveIfChanged(serverAddress("Https", "other.example", 443));
    expect(set).toHaveBeenCalledTimes(2);
    // The fallback flag is part of what is stored.
    await setting.saveIfChanged(
      serverAddress("Http", "192.168.1.20", 8096, "", true),
    );
    await setting.saveIfChanged(
      serverAddress("Http", "192.168.1.20", 8096, "", false),
    );
    expect(set).toHaveBeenCalledTimes(4);
  });

  it("an http address is kept as http: the cleartext yes is asked again, from the scheme", async () => {
    const setting = new ServerSetting(new Kv());
    await setting.save(serverAddress("Http", "media.example", 8096));
    expect((await setting.load())?.scheme).toBe("Http");
  });

  it.each([
    ["nothing stored", null],
    ["not JSON", "{not json"],
    ["not an object", "42"],
    ["null", "null"],
    [
      "another version",
      JSON.stringify({
        v: 2,
        address: {
          scheme: "Https",
          host: "a.example",
          port: 443,
          subpath: "",
          viaFallback: false,
        },
      }),
    ],
    [
      "an extra key",
      JSON.stringify({
        v: 1,
        extra: 1,
        address: {
          scheme: "Https",
          host: "a.example",
          port: 443,
          subpath: "",
          viaFallback: false,
        },
      }),
    ],
    [
      "another scheme",
      JSON.stringify({
        v: 1,
        address: {
          scheme: "Ftp",
          host: "a.example",
          port: 21,
          subpath: "",
          viaFallback: false,
        },
      }),
    ],
    [
      "a port out of range",
      JSON.stringify({
        v: 1,
        address: {
          scheme: "Https",
          host: "a.example",
          port: 99999,
          subpath: "",
          viaFallback: false,
        },
      }),
    ],
    [
      "userinfo in the host",
      JSON.stringify({
        v: 1,
        address: {
          scheme: "Https",
          host: "user@a.example",
          port: 443,
          subpath: "",
          viaFallback: false,
        },
      }),
    ],
    [
      "an empty host",
      JSON.stringify({
        v: 1,
        address: {
          scheme: "Https",
          host: "",
          port: 443,
          subpath: "",
          viaFallback: false,
        },
      }),
    ],
    [
      "a subpath with a dot segment",
      JSON.stringify({
        v: 1,
        address: {
          scheme: "Https",
          host: "a.example",
          port: 443,
          subpath: "/../x",
          viaFallback: false,
        },
      }),
    ],
    ["a missing address", JSON.stringify({ v: 1 })],
  ])("%s fails closed to no address", async (_name, text) => {
    const kv = new Kv();
    if (text !== null) kv.values.set(KEY, text);
    expect(await new ServerSetting(kv).load()).toBeNull();
  });

  it("a store that fails reads as no address and never throws, on load or save", async () => {
    const kv = new Kv();
    const setting = new ServerSetting(kv);
    kv.failGet = true;
    expect(await setting.load()).toBeNull();
    kv.failSet = true;
    await expect(
      setting.save(serverAddress("Https", "media.example", 443)),
    ).resolves.toBeUndefined();
  });
});
