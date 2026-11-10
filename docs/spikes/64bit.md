# 64-bit Arithmetic Spike Results

## Decision Rule

Use `bigint` unless it fails a vector on the device or is more than 5× slower than halves. If sorting 10,000 items takes longer than ~3 seconds, flag it.

## Results

| Check | Node | Fire TV Stick |
|-------|------|---------------|
| splitmix64 vectors: X/Y passed |  |  |
| splitmix64 chain: X/Y passed |  |  |
| fnv1a64 vectors: X/Y passed |  |  |
| splitmix64 halves vectors: X/Y passed |  |  |
| splitmix64 100,000 calls (ms) |  |  |
| splitmix64 halves 100,000 calls (ms) |  |  |
| sort 10,000 items by 64-bit key (ms) |  |  |

## Instructions for Device Testing

1. Bundle the following files into the app:
   - `../stationbreaktv/docs/rules-format/vectors/splitmix64.json`
   - `../stationbreaktv/docs/rules-format/vectors/fnv1a64.json`

2. Call `runOnDevice` with the loaded vector data:
   ```javascript
   import { runOnDevice } from './spike/64bit/device';
   
   // Load vector data from bundled files
   const splitmixVectors = /* loaded splitmix64.json */;
   const fnvVectors = /* loaded fnv1a64.json */;
   
   runOnDevice(splitmixVectors, fnvVectors);
   ```

3. Check the debug console for results.
