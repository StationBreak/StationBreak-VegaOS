// Writes src/live/assets/snow0..3.png: the live screen's snow, Fire's four 480 x 270 greyscale frames (`Snow.kt`), made once here because the app
// has no way to draw a bitmap that size cheaply at run time. The grain is our own (a seeded mulberry32), not Kotlin's Random: noise is noise.
// Run from app/: node scripts/gen-snow.js
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

const WIDTH = 480;
const HEIGHT = 270;

let state = 0x5b;
const random = () => {
  state = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(state ^ (state >>> 15), state | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return (t ^ (t >>> 14)) >>> 0;
};

const chunk = (type, data) => {
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(zlib.crc32(body), body.length + 4);
  return out;
};

const header = Buffer.alloc(13); // 8 bits a pixel, greyscale
header.writeUInt32BE(WIDTH, 0);
header.writeUInt32BE(HEIGHT, 4);
header[8] = 8;

const dir = path.join(__dirname, "..", "src", "live", "assets");
for (let frame = 0; frame < 4; frame++) {
  const rows = Buffer.alloc((WIDTH + 1) * HEIGHT); // each row: filter 0, then the greys
  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 1; x <= WIDTH; x++)
      rows[y * (WIDTH + 1) + x] = random() & 0xff;
  }
  fs.writeFileSync(
    path.join(dir, `snow${frame}.png`),
    Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk("IHDR", header),
      chunk("IDAT", zlib.deflateSync(rows)),
      chunk("IEND", Buffer.alloc(0)),
    ]),
  );
}
