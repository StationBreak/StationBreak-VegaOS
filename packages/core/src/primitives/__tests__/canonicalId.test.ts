import { normaliseId, strictId } from '../canonicalId';
import { loadVectorFile } from '../../testing/vectors';

describe('canonicalId functions', () => {
  const vectors = loadVectorFile('canonical-id.json');

  test('passes all vector cases', () => {
    const vectorCases = vectors.vectors;
    for (let i = 0; i < vectorCases.length; i++) {
      const testCase = vectorCases[i];
      const input = testCase.input;
      const expectedNormalised = testCase.normalised === null ? null : testCase.normalised;
      const expectedStrict = testCase.strict === null ? null : testCase.strict;
      
      const actualNormalised = normaliseId(input);
      const actualStrict = strictId(input);
      
      expect(actualNormalised).toBe(expectedNormalised, `Normalise case ${i} failed: input ${input}`);
      expect(actualStrict).toBe(expectedStrict, `Strict case ${i} failed: input ${input}`);
    }
  });
});
