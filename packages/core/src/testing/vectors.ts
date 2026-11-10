import * as fs from 'fs';
import * as path from 'path';

/**
 * Test helper: reads from disk. Never copy or edit a vector file.
 */
export function loadVectorFile(name: string): any { // eslint-disable-line @typescript-eslint/no-explicit-any
  const repoRoot = path.resolve(__dirname, '../../../..');
  const vectorPath = path.join(repoRoot, '../stationbreaktv/docs/rules-format/vectors', name);
  const content = fs.readFileSync(vectorPath, 'utf-8');
  return JSON.parse(content);
}
