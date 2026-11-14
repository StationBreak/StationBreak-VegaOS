import React, { useEffect, useState } from "react";
import { ScrollView, StyleSheet, Text } from "react-native";
import { HOST } from "./host.local";

// Device checks for the StationBreak Vega port. Synthetic data only.
const BASE = `http://${HOST}:18731`;
const AUTH = 'MediaBrowser Token="synthetic-token-0000"';

async function fetchCheck(code: string, method: string): Promise<string> {
  try {
    const r = await fetch(`${BASE}/start?code=${code}&m=${method}`, {
      method,
      redirect: "manual",
      headers: { Authorization: AUTH, "Content-Type": "application/json" },
      body: method === "POST" ? '{"Pw":"synthetic-secret"}' : undefined,
    });
    return `fetch ${code} ${method} status=${r.status} url=${r.url}`;
  } catch (e) {
    return `fetch ${code} ${method} THREW ${String(e)}`;
  }
}

function xhrCheck(): Promise<string> {
  return new Promise((resolve) => {
    try {
      const x = new XMLHttpRequest();
      x.open("GET", BASE + "/start?code=302&m=XHR");
      x.setRequestHeader("Authorization", AUTH);
      x.onload = () =>
        resolve("xhr status=" + x.status + " url=" + x.responseURL);
      x.onerror = () => resolve("xhr error");
      x.send();
    } catch (e) {
      resolve("xhr THREW " + String(e));
    }
  });
}

export const App = () => {
  const [lines, setLines] = useState<string[]>(["running..."]);
  useEffect(() => {
    (async () => {
      const all: string[] = [];
      for (const code of ["301", "302", "303", "307", "308"]) {
        for (const m of ["GET", "POST", "DELETE"]) {
          all.push(await fetchCheck(code, m));
        }
      }
      all.push(await xhrCheck());
      all.push("done");
      try {
        await fetch(BASE + "/report", { method: "POST", body: all.join("\n") });
      } catch (e) {
        all.push("report failed " + String(e));
      }
      setLines(all);
    })();
  }, []);
  return (
    <ScrollView style={styles.bg}>
      {lines.map((l, i) => (
        <Text key={i} style={styles.t}>
          {l}
        </Text>
      ))}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  bg: { backgroundColor: "#111", flex: 1, padding: 40 },
  t: { color: "#eee", fontSize: 18 },
});
