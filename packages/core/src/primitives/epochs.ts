export function floorDiv(a: bigint, b: bigint): bigint {
  // BigInt division truncates towards zero, so we need to adjust for negative dividends
  const quotient = a / b;
  const remainder = a % b;
  
  // If remainder is non-zero and signs of dividend and divisor differ, subtract 1
  if (remainder !== 0n && (a < 0n) !== (b < 0n)) {
    return quotient - 1n;
  }
  
  return quotient;
}

export function floorMod(a: bigint, b: bigint): bigint {
  return a - b * floorDiv(a, b);
}

export interface BroadcastDay { 
  utcOffsetMinutes: number; 
  start: string; 
  epochHours: number 
}

export function epochOf(t: bigint, d: BroadcastDay): { n: bigint; epochStart: bigint } {
  const offsetMs = BigInt(d.utcOffsetMinutes) * 60000n;
  const [hours, minutes] = d.start.split(':').map(Number);
  const startMs = (BigInt(hours) * 60n + BigInt(minutes)) * 60000n;
  const epochMs = BigInt(d.epochHours) * 3600000n;
  
  const n = floorDiv(t + offsetMs - startMs, epochMs);
  const epochStart = n * epochMs + startMs - offsetMs;
  
  return { n, epochStart };
}
