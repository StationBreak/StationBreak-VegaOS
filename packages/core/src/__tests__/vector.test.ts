import * as fs from 'fs';
import * as path from 'path';

test('fnv1a64 vector file should contain at least one case', () => {
  const vectorPath = path.resolve(__dirname, '../../../../../stationbreaktv/docs/rules-format/vectors/fnv1a64.json');
  
  expect(fs.existsSync(vectorPath)).toBe(true);
  
  const content = fs.readFileSync(vectorPath, 'utf-8');
  const data = JSON.parse(content);
  
  if (Array.isArray(data)) {
    expect(data.length).toBeGreaterThan(0);
  } else if (data.cases && Array.isArray(data.cases)) {
    expect(data.cases.length).toBeGreaterThan(0);
  } else {
    fail('Vector file format is invalid');
  }
});
