interface Vector64 {
  dec: string;
  hex: string;
  hi: string;
  lo: string;
}

interface SplitMixVector {
  description: string;
  source: string;
  vectors: Array<{
    input: Vector64;
    output: Vector64;
  }>;
  chain: Array<{
    input: Vector64;
    output: Vector64;
  }>;
}

interface FnvVector {
  description: string;
  source: string;
  vectors: Array<{
    bytesHex: string;
    output: Vector64;
  }>;
}

export function runChecks(
  splitmixVectors: SplitMixVector,
  fnvVectors: FnvVector,
  now: () => number
): string[] {
  const results: string[] = [];
  
  // Import functions dynamically to avoid circular dependencies
  const { splitmix64 } = require('./splitmix64');
  const { splitmix64Halves } = require('./splitmix64Halves');
  const { fnv1a64 } = require('./fnv1a64');
  
  // Test splitmix64 vectors
  let splitmixPassed = 0;
  let splitmixTotal = 0;
  
  for (const vector of splitmixVectors.vectors) {
    splitmixTotal++;
    const input = BigInt(vector.input.dec);
    const expected = vector.output.dec;
    const result = splitmix64(input).toString();
    if (result === expected) {
      splitmixPassed++;
    }
  }
  
  results.push(`splitmix64 vectors: ${splitmixPassed}/${splitmixTotal} passed`);
  
  // Test splitmix64 chain
  let chainPassed = 0;
  let chainTotal = 0;
  
  if (splitmixVectors.chain && splitmixVectors.chain.length > 0) {
    let chainValue = BigInt(splitmixVectors.chain[0].input.dec);
    for (let i = 0; i < splitmixVectors.chain.length; i++) {
      chainTotal++;
      const expected = splitmixVectors.chain[i].output.dec;
      const result = splitmix64(chainValue).toString();
      if (result === expected) {
        chainPassed++;
        chainValue = BigInt(result);
      } else {
        break;
      }
    }
  }
  
  results.push(`splitmix64 chain: ${chainPassed}/${chainTotal} passed`);
  
  // Test fnv1a64 vectors
  let fnvPassed = 0;
  let fnvTotal = 0;
  
  for (const vector of fnvVectors.vectors) {
    fnvTotal++;
    const bytes = new Uint8Array(vector.bytesHex.match(/.{1,2}/g)!.map(byte => parseInt(byte, 16)));
    const expected = vector.output.dec;
    const result = fnv1a64(bytes).toString();
    if (result === expected) {
      fnvPassed++;
    }
  }
  
  results.push(`fnv1a64 vectors: ${fnvPassed}/${fnvTotal} passed`);
  
  // Test splitmix64 halves implementation
  let splitmixHalvesPassed = 0;
  let splitmixHalvesTotal = 0;
  
  for (const vector of splitmixVectors.vectors) {
    splitmixHalvesTotal++;
    const inputHi = parseInt(vector.input.hi, 16);
    const inputLo = parseInt(vector.input.lo, 16);
    const expectedHi = parseInt(vector.output.hi, 16);
    const expectedLo = parseInt(vector.output.lo, 16);
    const [resultHi, resultLo] = splitmix64Halves(inputHi, inputLo);
    if (resultHi === expectedHi && resultLo === expectedLo) {
      splitmixHalvesPassed++;
    }
  }
  
  results.push(`splitmix64 halves vectors: ${splitmixHalvesPassed}/${splitmixHalvesTotal} passed`);
  
  // Benchmark splitmix64
  const startSplitmix = now();
  let value = 0x12345678n;
  for (let i = 0; i < 100000; i++) {
    value = splitmix64(value);
  }
  const splitmixTime = now() - startSplitmix;
  results.push(`splitmix64 100,000 calls: ${splitmixTime.toFixed(2)}ms`);
  
  // Benchmark splitmix64 halves
  const startSplitmixHalves = now();
  let hi = 0x12345678;
  let lo = 0x9abcdef0;
  for (let i = 0; i < 100000; i++) {
    [hi, lo] = splitmix64Halves(hi, lo);
  }
  const splitmixHalvesTime = now() - startSplitmixHalves;
  results.push(`splitmix64 halves 100,000 calls: ${splitmixHalvesTime.toFixed(2)}ms`);
  
  // Sort benchmark
  const itemCount = 10000;
  const items: bigint[] = [];
  for (let i = 0; i < itemCount; i++) {
    items.push(splitmix64(BigInt(i)));
  }
  
  const startSort = now();
  items.sort((a, b) => {
    if (a < b) return -1;
    if (a > b) return 1;
    return 0;
  });
  const sortTime = now() - startSort;
  results.push(`sort 10,000 items by 64-bit key: ${sortTime.toFixed(2)}ms`);
  
  return results;
}
