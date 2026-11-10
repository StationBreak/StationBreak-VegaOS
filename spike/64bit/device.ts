export function runOnDevice(splitmixVectors: any, fnvVectors: any) {
  const { runChecks } = require('./checks');
  
  const results = runChecks(splitmixVectors, fnvVectors, () => Date.now());
  
  for (const result of results) {
    console.log(result);
  }
}
