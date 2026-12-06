import {
  CHANNEL_CHANGE_KEY,
  CHANNEL_CHANGE_LABELS,
  ChannelChangeSetting,
  decodeChannelChange,
  nextChannelChange,
} from "./channelChange";

// Fire's ChannelChangeStyle (core/ui ChannelChangeStore.kt at 94c4c413): Stan (the default) or the static ("snow"), stored as "stan" / "snow".

const memory = (initial: string | null = null) => {
  const store = { value: initial, fail: false };
  return {
    store,
    kv: {
      getItem: async () => {
        if (store.fail) throw new Error("synthetic");
        return store.value;
      },
      setItem: async (_k: string, v: string) => {
        if (store.fail) throw new Error("synthetic");
        store.value = v;
      },
      removeItem: async () => undefined,
    },
  };
};

describe("the channel-change style", () => {
  it("has Fire's words", () => {
    expect(CHANNEL_CHANGE_LABELS).toEqual({
      stan: "Stand-by card",
      snow: "Static",
    });
  });

  it("reads the static only from exactly 'snow': a missing, unknown or odd value is the stand-by card", () => {
    expect(decodeChannelChange("snow")).toBe("snow");
    for (const v of [null, "stan", "Snow", "SNOW", "", " snow", "static"]) {
      expect(decodeChannelChange(v)).toBe("stan");
    }
  });

  it("cycles the stand-by card, the static, the stand-by card", () => {
    expect(nextChannelChange("stan")).toBe("snow");
    expect(nextChannelChange("snow")).toBe("stan");
  });

  it("loads the stand-by card when nothing is stored, and what was saved after a save, under Fire's words and its own plain key", async () => {
    const { store, kv } = memory();
    const setting = new ChannelChangeSetting(kv);
    expect(await setting.load()).toBe("stan");
    expect(await setting.save("snow")).toBe(true);
    expect(store.value).toBe("snow");
    expect(CHANNEL_CHANGE_KEY).toBe("stationbreak.channelchange.v1");
    expect(await new ChannelChangeSetting(kv).load()).toBe("snow");
  });

  it("a store that fails reads as the stand-by card and saves as false, and never throws", async () => {
    const { store, kv } = memory("snow");
    store.fail = true;
    const setting = new ChannelChangeSetting(kv);
    expect(await setting.load()).toBe("stan");
    expect(await setting.save("snow")).toBe(false);
  });
});
