import { epochOf, floorDiv, floorMod } from "../epochs";
import { loadVectorFile } from "../../testing/vectors";

interface TestCase {
  input: {
    t: string;
    utcOffsetMinutes: number;
    start: string;
    epochHours: number;
  };
  output: {
    n: string;
    epochStart: string;
  };
}

const file = loadVectorFile<{ vectors: TestCase[] }>("epoch-math.json");

describe("epochs", () => {
  test("every vector case", () => {
    const failures: string[] = [];
    
    file.vectors.forEach((testCase, i) => {
      const t = BigInt(testCase.input.t);
      const result = epochOf(t, {
        utcOffsetMinutes: testCase.input.utcOffsetMinutes,
        start: testCase.input.start,
        epochHours: testCase.input.epochHours
      });
      
      if (result.n.toString() !== testCase.output.n) {
        failures.push(
          `case ${i}: input t=${testCase.input.t}, expected n=${testCase.output.n}, got n=${result.n}`
        );
      }
      
      if (result.epochStart.toString() !== testCase.output.epochStart) {
        failures.push(
          `case ${i}: input t=${testCase.input.t}, expected epochStart=${testCase.output.epochStart}, got epochStart=${result.epochStart}`
        );
      }
    });
    
    expect(failures).toEqual([]);
  });

  test("floorDiv and floorMod functions", () => {
    const failures: string[] = [];
    
    // Test basic floorDiv cases
    const divCases: [bigint, bigint, bigint][] = [
      [7n, 3n, 2n],
      [-7n, 3n, -3n],
      [7n, -3n, -3n],
      [-7n, -3n, 2n],
      [0n, 1n, 0n],
      [1n, 1n, 1n],
      [-1n, 1n, -1n]
    ];
    
    for (const [a, b, expected] of divCases) {
      const result = floorDiv(a, b);
      if (result !== expected) {
        failures.push(`floorDiv(${a}, ${b}): expected ${expected}, got ${result}`);
      }
    }
    
    // Test basic floorMod cases
    const modCases: [bigint, bigint, bigint][] = [
      [7n, 3n, 1n],
      [-7n, 3n, 2n],
      [7n, -3n, -2n],
      [-7n, -3n, 1n],
      [0n, 5n, 0n]
    ];
    
    for (const [a, b, expected] of modCases) {
      const result = floorMod(a, b);
      if (result !== expected) {
        failures.push(`floorMod(${a}, ${b}): expected ${expected}, got ${result}`);
      }
    }
    
    // Worked example from spec: UTC-5, start "06:00", epochHours 24, t = 0
    const offsetMs = -300n * 60000n;  // -300 minutes * 60000 ms/minute
    const startMs = (6n * 60n + 0n) * 60000n;  // 06:00 * 60000 ms/minute
    const epochMs = 24n * 3600000n;  // 24 hours * 3600000 ms/hour
    const t = 0n;
    
    const n = floorDiv(t + offsetMs - startMs, epochMs);
    const epochStart = n * epochMs + startMs - offsetMs;
    const modResult = floorMod(-39600000n, 86400000n);
    
    if (n.toString() !== "-1") {
      failures.push(`Worked example n: expected -1, got ${n}`);
    }
    
    if (epochStart.toString() !== "-46800000") {
      failures.push(`Worked example epochStart: expected -46800000, got ${epochStart}`);
    }
    
    if (modResult.toString() !== "46800000") {
      failures.push(`Worked example floorMod: expected 46800000, got ${modResult}`);
    }
    
    expect(failures).toEqual([]);
  });
});
