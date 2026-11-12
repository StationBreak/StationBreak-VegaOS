import React, { useEffect, useState } from "react";
import { Text, View } from "react-native";
import AsyncStorage from "@amazon-devices/react-native-async-storage__async-storage";
import { KeystoreSpike } from "@amazon-devices/keystorespike";

const URL = "http://10.0.2.2:8765/";
const KEY = "spike-key-v1";
const TMP = "spike-tmp-v1";
const SLOT = "spike.sealed.v1";
const CH = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

const b64 = (b: number[]): string => {
  let o = "";
  for (let i = 0; i < b.length; i += 3) {
    const n = (b[i] << 16) | ((b[i + 1] ?? 0) << 8) | (b[i + 2] ?? 0);
    o += CH[n >> 18] + CH[(n >> 12) & 63];
    o += i + 1 < b.length ? CH[(n >> 6) & 63] : "=";
    o += i + 2 < b.length ? CH[n & 63] : "=";
  }
  return o;
};
const unb64 = (s: string): number[] => {
  const o: number[] = [];
  let acc = 0,
    bits = 0;
  for (const c of s) {
    if (c === "=") break;
    acc = (acc << 6) | CH.indexOf(c);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      o.push((acc >> bits) & 255);
    }
  }
  return o;
};
const tamperCt = (ctB64: string) => {
  const b = unb64(ctB64);
  b[5] ^= 1;
  return b64(b);
};

const post = async (tag: string, data: unknown) => {
  try {
    await fetch(URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tag, data }),
    });
  } catch (e) {
    /* ignore */
  }
};

const run = async () => {
  const r: Record<string, unknown> = {};
  const synthetic = Array.from({ length: 32 }, (_, i) => (i * 7 + 3) & 255);
  const ptB64 = b64(synthetic);
  const aadB64 = b64(
    Array.from("hdr|spike-key-v1").map((c) => c.charCodeAt(0)),
  );
  const badAad = b64(
    Array.from("hdr|spike-key-v2").map((c) => c.charCodeAt(0)),
  );

  r.ensure = KeystoreSpike.ensureKey(KEY);

  // previously stored sealed blob (from an earlier launch), if any
  const prev = await AsyncStorage.getItem(SLOT);
  if (prev) {
    const p = JSON.parse(prev);
    const o: any = KeystoreSpike.open(KEY, p.ivB64, p.ctB64, aadB64);
    r.previousBlob = {
      found: true,
      opened: o.plaintextB64 === ptB64,
      raw: o.error ?? "ok",
    };
  } else {
    r.previousBlob = { found: false };
  }

  const sealed: any = KeystoreSpike.seal(KEY, ptB64, aadB64);
  r.sealOk = !sealed.error;
  r.sealErr = sealed.error;
  if (!sealed.error) {
    r.ivLen = unb64(sealed.ivB64).length;
    r.ctLen = unb64(sealed.ctB64).length; // expect 32 + 16 tag
    const mem = sealed;
    await AsyncStorage.setItem(SLOT, JSON.stringify(sealed));
    const o: any = KeystoreSpike.open(KEY, mem.ivB64, mem.ctB64, aadB64);
    r.roundTrip = o.plaintextB64 === ptB64;
    r.roundTripErr = o.error;
    const t1: any = KeystoreSpike.open(
      KEY,
      mem.ivB64,
      tamperCt(mem.ctB64),
      aadB64,
    );
    r.tamperCtRejected = !!t1.error && !t1.plaintextB64;
    r.tamperCtMsg = t1.error;
    const t2: any = KeystoreSpike.open(KEY, mem.ivB64, mem.ctB64, badAad);
    r.tamperAadRejected = !!t2.error && !t2.plaintextB64;
    r.tamperAadMsg = t2.error;
    const s2: any = KeystoreSpike.seal(KEY, ptB64, aadB64);
    r.freshIv = s2.ivB64 !== mem.ivB64;
    r.freshCt = s2.ctB64 !== mem.ctB64;
  }

  // removeKey lifecycle on a throwaway key
  r.tmpEnsure1 = KeystoreSpike.ensureKey(TMP);
  const ts: any = KeystoreSpike.seal(TMP, ptB64, aadB64);
  r.tmpRemove = KeystoreSpike.removeKey(TMP);
  r.tmpOpenAfterRemove = ts.error
    ? "seal failed"
    : KeystoreSpike.open(TMP, ts.ivB64, ts.ctB64, aadB64);
  r.tmpEnsure2 = KeystoreSpike.ensureKey(TMP);
  KeystoreSpike.removeKey(TMP);
  await post("result", r);
  return r;
};

export const App = () => {
  const [txt, setTxt] = useState("running");
  useEffect(() => {
    run().then(
      (r) => setTxt(JSON.stringify(r, null, 1)),
      (e) => {
        post("crash", String(e));
        setTxt(String(e));
      },
    );
  }, []);
  return (
    <View style={{ flex: 1, backgroundColor: "#000" }}>
      <Text style={{ color: "#fff", fontSize: 18 }}>{txt}</Text>
    </View>
  );
};
