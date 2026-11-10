import { fnv1a64 } from '../fnv1a64';
import { loadVectorFile } from '../../testing/vectors';

describe('fnv1a64', () => {
  const vectors = loadVectorFile('fnv1a64.json');

  test('passes all vector cases', () => {
    const vectorCases = vectors.vectors;
    for (let i = 0; i < vectorCases.length; i++) {
      const testCase = vectorCases[i];
      
      // Convert hex string to Uint8Array
      const bytesHex = testCase.bytesHex;
      const byteLength = bytesHex.length / 2;
      const bytes = new Uint8Array(byteLength);
      for (let j = 0; j < byteLength; j++) {
        bytes[j] = parseInt(bytesHex.substr(j * 2, 2), 16);
      }
      
      const expected = testCase.output.dec;
      const actual = fnv1a64(bytes).toString();
      
      expect(actual).toBe(expected, `Vector case ${i} failed: input ${bytesHex}`);
    }
  });
});
