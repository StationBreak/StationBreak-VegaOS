import React, { useEffect, useState } from "react";
import { ScrollView, StyleSheet, Text } from "react-native";
import { HOST } from "./host.local";

// TLS checks (untrusted certificate, http-to-https redirect) for StationBreak's Vega port. Synthetic data only.
const HTTP = `http://${HOST}:18751`;
const HTTPS = `https://${HOST}:18752`;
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
      all.push(await run("direct https GET", HTTPS + "/target?case=direct"));
      all.push(
        await run(
          "direct https POST",
          HTTPS + "/target?case=directpost",
          "POST",
        ),
      );
      all.push(await run("upgrade GET", HTTP + "/start?case=upgrade"));
      all.push(
        await run("upgrade307 POST", HTTP + "/start?case=upgrade307", "POST"),
      );
      all.push("done");
      try {
        await fetch(HTTP + "/report", { method: "POST", body: all.join("\n") });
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
