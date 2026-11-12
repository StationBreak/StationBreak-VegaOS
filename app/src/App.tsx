import React, { useEffect, useState } from "react";
import { FlatList, Pressable, StyleSheet, Text, View } from "react-native";
import { runEngine, type EngineRun } from "./runEngine";
import { conditions, postFocus, postReport } from "./report";

// A plain, TV-safe first screen: it proves the engine runs on the device. Not the guide design.

const LIBRARY_SIZE = 5000;
// Sizes the debug report also times; 15000 is the core size test's library.
const REPORT_SIZES = [1000, 15000];
const WARM_RUNS = 2;

// `performance.now` where Hermes has it, else the wall clock.
const clock: () => number =
  typeof performance !== "undefined" && typeof performance.now === "function"
    ? () => performance.now()
    : () => Date.now();
const clockName = clock === Date.now ? "Date.now" : "performance.now";

// The device's standard offset (not daylight saving): the larger of January's and July's offsets, west-positive.
function standardOffsetMinutes(now: Date): number {
  const year = now.getFullYear();
  const jan = new Date(year, 0, 1).getTimezoneOffset();
  const jul = new Date(year, 6, 1).getTimezoneOffset();
  return -Math.max(jan, jul);
}

function runAt(librarySize: number): EngineRun {
  const now = new Date();
  return runEngine({
    librarySize,
    nowMs: BigInt(now.getTime()),
    offsetMinutes: standardOffsetMinutes(now),
    clock,
  });
}

const ms = (value: number) => `${value.toFixed(1)} ms`;

export const App = () => {
  const [run, setRun] = useState<EngineRun | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // Let "Planning..." paint first: the engine blocks the JS thread while it runs.
    const timer = setTimeout(async () => {
      try {
        const first = runAt(LIBRARY_SIZE);
        setRun(first);
        if (__DEV__) {
          const runs = [{ label: "cold", run: first }];
          for (let i = 0; i < WARM_RUNS; i++) {
            runs.push({ label: `warm${i + 1}`, run: runAt(LIBRARY_SIZE) });
          }
          for (const size of REPORT_SIZES) {
            runs.push({ label: `size${size}`, run: runAt(size) });
          }
          await postReport(conditions(clockName), runs);
        }
      } catch (e) {
        setError(String(e));
      }
    }, 100);
    return () => clearTimeout(timer);
  }, []);

  return (
    <View style={styles.screen}>
      <Text style={styles.title}>StationBreak</Text>
      {error !== null && (
        <Text style={styles.error}>Engine failed: {error}</Text>
      )}
      {run === null && error === null && (
        <Text style={styles.text}>Planning...</Text>
      )}
      {run !== null && (
        <>
          <Text style={styles.text}>
            Synthetic library of {run.librarySize} items ({run.itemCount} movies
            and episodes). Plan {ms(run.timings.planMs)}, build today{" "}
            {ms(run.timings.daysMs)} ({clockName}).
          </Text>
          <FlatList
            data={run.channels}
            initialNumToRender={12}
            windowSize={5}
            maxToRenderPerBatch={12}
            updateCellsBatchingPeriod={50}
            removeClippedSubviews
            keyExtractor={(row) => String(row.number)}
            renderItem={({ item, index }) => (
              <Row
                number={item.number}
                name={item.name}
                nowPlaying={item.nowPlaying}
                first={index === 0}
              />
            )}
          />
        </>
      )}
    </View>
  );
};

const Row = (props: {
  number: number;
  name: string;
  nowPlaying: string | null;
  first: boolean;
}) => {
  const [focused, setFocused] = useState(false);
  return (
    <Pressable
      role="button"
      accessibilityHint="Does nothing yet"
      hasTVPreferredFocus={props.first}
      onFocus={() => {
        setFocused(true);
        if (__DEV__) {
          postFocus(props.number);
        }
      }}
      onBlur={() => setFocused(false)}
      style={[styles.row, focused && styles.rowFocused]}
    >
      <Text style={styles.number}>{props.number}</Text>
      <Text style={styles.name}>{props.name}</Text>
      <Text style={styles.playing}>{props.nowPlaying ?? "Off air"}</Text>
    </Pressable>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#101418", padding: 48 },
  title: { color: "#ffffff", fontSize: 40, fontWeight: "bold" },
  text: { color: "#c8d0d8", fontSize: 24, marginVertical: 16 },
  error: { color: "#ff8080", fontSize: 24, marginVertical: 16 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 10,
    paddingHorizontal: 20,
    borderWidth: 3,
    borderColor: "transparent",
  },
  rowFocused: { borderColor: "#ffffff", backgroundColor: "#243040" },
  number: { color: "#ffcc33", fontSize: 28, width: 90 },
  name: { color: "#ffffff", fontSize: 28, flex: 1 },
  playing: { color: "#c8d0d8", fontSize: 26, width: 360 },
});
