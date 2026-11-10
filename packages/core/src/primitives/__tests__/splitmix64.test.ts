import { splitmix64 } from '../splitmix64';
import { loadVectorFile } from '../../testing/vectors';

describe('splitmix64', () => {
  const vectors = loadVectorFile('splitmix64.json');

  test('passes all vector cases', () => {
    // Test individual vectors
    const vectorCases = vectors.vectors;
    for (let i = 0; i < vectorCases.length; i++) {
      const testCase = vectorCases[i];
      const input = BigInt(testCase.input.dec);
      const expected = testCase.output.dec;
      const actual = splitmix64(input).toString();
      
      expect(actual).toBe(expected, `Vector case ${i} failed: input ${testCase.input.dec}`);
    }

    // Test chain
    const chain = vectors.chain;
    let current = BigInt(chain.start.dec);
    
    for (let i = 0; i < chain.outputs.length; i++) {
      const expected = chain.outputs[i].dec;
      current = splitmix64(current);
      const actual = current.toString();
      
      expect(actual).toBe(expected, `Chain case ${i} failed: input ${chain.outputs[i > 0 ? i - 1 : 0].dec}`);
    }
  });
});
