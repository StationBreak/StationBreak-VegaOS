import React, { useEffect, useState } from "react";
import { ScrollView, StyleSheet, Text } from "react-native";
import { HOST } from "./host.local";

// Second redirect matrix (host change, A-B-A, same-origin path, cookies) for StationBreak's Vega port. Synthetic data only.
const H1 = `http://${HOST}:18731`;
const B1 = `http://${HOST}:18732`;
const AUTH = 'MediaBrowser Token="synthetic-token-0000"';

async function run(
  label: string,
  url: string,
  method = "GET",
  init: RequestInit = {},
): Promise<string> {
  try {
    const r = await fetch(url, {
      method,
      redirect: "manual",
      credentials: "omit",
      headers: { Authorization: AUTH, "Content-Type": "application/json" },
      body: method === "POST" ? '{"Pw":"synthetic-secret"}' : undefined,
      ...init,
    });
    return `${label} status=${r.status} redirected=${String(r.redirected)} url=${r.url}`;
  } catch (e) {
    return `${label} THREW ${String(e)}`;
  }
}

export const App = () => {
  const [lines, setLines] = useState<string[]>(["running..."]);
  useEffect(() => {
    (async () => {
      const all: string[] = [];
      all.push(await run("host GET", H1 + "/start?case=host"));
      all.push(await run("host307 POST", H1 + "/start?case=host307", "POST"));
      all.push(await run("aba GET", H1 + "/start?case=aba"));
      all.push(await run("path GET", H1 + "/start?case=path"));
      all.push(await run("cookie GET", H1 + "/start?case=cookie"));
      all.push(
        await run("cookie later same port", H1 + "/later?case=cookie-later"),
      );
      all.push(
        await run("cookie later other port", B1 + "/later?case=cookie-port"),
      );
      all.push("done");
      try {
        await fetch(H1 + "/report", { method: "POST", body: all.join("\n") });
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
