import type { KeyValuePort } from "@stationbreak/core";
import { DayKeeper, traceDays } from "./dayKeeper";

class MemoryKv implements KeyValuePort {
  readonly items = new Map<string, string>();
  failWrites = false;
  failReads = false;
  async getItem(key: string) {
    if (this.failReads) throw new Error("io");
    return this.items.get(key) ?? null;
  }
  async setItem(key: string, value: string) {
    if (this.failWrites) throw new Error("io");
    this.items.set(key, value);
  }
  async removeItem(key: string) {
    this.items.delete(key);
  }
}

const hex = (n: number) => n.toString(16).padStart(32, "0");
const A = { server: hex(1), user: hex(2) };
const B = { server: hex(1), user: hex(3) };

describe("DayKeeper", () => {
  it("reads back what it wrote, and lists the names of the account", async () => {
    const kv = new MemoryKv();
    const keeper = new DayKeeper(kv);
    expect(await keeper.write(A, "10_20_1", "days")).toBe(true);
    expect(await keeper.write(A, "30_40_1", "more")).toBe(true);
    expect(await keeper.read(A, "10_20_1")).toEqual({
      kind: "present",
      text: "days",
    });
    expect(await keeper.names(A)).toEqual(["10_20_1", "30_40_1"]);
    expect(await keeper.read(A, "50_60_1")).toEqual({ kind: "absent" });
    // A keeper made after a restart finds them through the index.
    expect(await new DayKeeper(kv).names(A)).toEqual(["10_20_1", "30_40_1"]);
  });

  it("deletes a file and its name", async () => {
    const kv = new MemoryKv();
    const keeper = new DayKeeper(kv);
    await keeper.write(A, "10_20_1", "days");
    expect(await keeper.delete(A, "10_20_1")).toBe(true);
    expect(await keeper.names(A)).toEqual([]);
    expect(await keeper.read(A, "10_20_1")).toEqual({ kind: "absent" });
    expect(await keeper.delete(A, "10_20_1")).toBe(true);
  });

  it("keeps the signed-in account's days only: a write for another account deletes the first one's (Fire's useAccount)", async () => {
    const kv = new MemoryKv();
    const keeper = new DayKeeper(kv);
    await keeper.write(A, "10_20_1", "a");
    await keeper.write(B, "10_20_1", "b");
    expect(await keeper.names(A)).toEqual([]);
    expect(await keeper.read(A, "10_20_1")).toEqual({ kind: "absent" });
    expect(await keeper.read(B, "10_20_1")).toEqual({
      kind: "present",
      text: "b",
    });
  });

  it("clear deletes every file and the index, and drops a write that began before it", async () => {
    const kv = new MemoryKv();
    const keeper = new DayKeeper(kv);
    await keeper.write(A, "10_20_1", "a");
    const racing = keeper.write(A, "30_40_1", "b");
    const cleared = keeper.clear();
    expect(await racing).toBe(false);
    expect(await cleared).toBe(true);
    expect([...kv.items.keys()]).toEqual([]);
  });

  it("refuses a name or an account that is not one of its own, without touching the store", async () => {
    const kv = new MemoryKv();
    const keeper = new DayKeeper(kv);
    expect(await keeper.write(A, "../etc", "x")).toBe(false);
    expect(await keeper.write(A, "UPPER", "x")).toBe(false);
    expect(await keeper.write({ server: "s", user: "u" }, "10_20_1", "x")).toBe(
      false,
    );
    expect(await keeper.read({ server: "s", user: "u" }, "10_20_1")).toEqual({
      kind: "absent",
    });
    expect(kv.items.size).toBe(0);
  });

  it("never throws for a storage fault: a read is failed, a write false", async () => {
    const kv = new MemoryKv();
    const keeper = new DayKeeper(kv);
    await keeper.write(A, "10_20_1", "a");
    kv.failReads = true;
    expect(await keeper.read(A, "10_20_1")).toEqual({ kind: "failed" });
    expect(await keeper.names(A)).toEqual([]);
    expect(await keeper.write(A, "30_40_1", "b")).toBe(false);
    expect(await keeper.clear()).toBe(false);
    kv.failReads = false;
    kv.failWrites = true;
    expect(await keeper.write(A, "30_40_1", "b")).toBe(false);
  });

  it("reads a damaged index as no files", async () => {
    const kv = new MemoryKv();
    kv.items.set("stationbreak.days.v1.index", "{broken");
    expect(await new DayKeeper(kv).names(A)).toEqual([]);
    kv.items.set("stationbreak.days.v1.index", '["not a name",7]');
    expect(await new DayKeeper(kv).names(A)).toEqual([]);
  });
});

describe("traceDays", () => {
  it("says only fixed words and whole numbers", () => {
    const log = jest.spyOn(console, "log").mockImplementation(() => undefined);
    traceDays({ kind: "Hit", chars: 5, ms: 12 });
    traceDays({ kind: "Miss", reason: "Snapshot" });
    traceDays({ kind: "Saved", chars: 5, ms: 3 });
    traceDays({ kind: "SaveFailed" });
    expect(log.mock.calls.map((c) => c[0])).toEqual([
      "[sb-debug] days:disk kind=hit n=12",
      "[sb-debug] days:disk kind=snapshot",
      "[sb-debug] days:disk kind=saved n=3",
      "[sb-debug] days:disk kind=savefailed",
    ]);
    log.mockRestore();
  });
});
