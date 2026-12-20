// Tekent het app-icoon en de zijbalk van de installer. Uitvoeren met: node scripts/make-assets.js
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const BG = [21, 23, 28], GREY = [104, 110, 124], AMBER = [255, 200, 61];
const BARS = [[0.28, GREY], [0.5, GREY], [0.86, AMBER], [0.64, AMBER], [0.36, GREY]];

function roundRect(x, y, w, h, r, color) {
  return (px, py) => {
    const dx = Math.max(x + r - px, px - (x + w - r), 0);
    const dy = Math.max(y + r - py, py - (y + h - r), 0);
    return px >= x && px <= x + w && py >= y && py <= y + h && dx * dx + dy * dy <= r * r ? color : null;
  };
}

function bars(cx, cy, size) {
  const step = size / BARS.length, w = step * 0.56;
  return BARS.map(([h, color], i) =>
    roundRect(cx - size / 2 + step * i + (step - w) / 2, cy - (size * h) / 2, w, size * h, w / 2, color));
}

// RGBA-pixels met 4x4 supersampling.
function render(width, height, shapes) {
  const out = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    let r = 0, g = 0, b = 0, n = 0;
    for (let s = 0; s < 16; s++) {
      const px = x + ((s % 4) + 0.5) / 4, py = y + (Math.floor(s / 4) + 0.5) / 4;
      let color = null;
      for (const shape of shapes) color = shape(px, py) ?? color;
      if (color) { r += color[0]; g += color[1]; b += color[2]; n++; }
    }
    if (n) out.set([r / n, g / n, b / n, (n / 16) * 255].map(Math.round), (y * width + x) * 4);
  }
  return out;
}

function png(width, height, rgba) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const len = Buffer.alloc(4), crc = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    crc.writeUInt32BE(zlib.crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head.set([8, 6, 0, 0, 0], 8);
  const rows = [];
  for (let y = 0; y < height; y++) rows.push(Buffer.from([0]), rgba.subarray(y * width * 4, (y + 1) * width * 4));
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0)),
  ]);
}

function bmp(width, height, rgba) {
  const stride = Math.ceil((width * 3) / 4) * 4;
  const out = Buffer.alloc(54 + stride * height);
  out.write('BM');
  out.writeUInt32LE(out.length, 2);
  out.writeUInt32LE(54, 10);
  out.writeUInt32LE(40, 14);
  out.writeInt32LE(width, 18);
  out.writeInt32LE(height, 22);
  out.writeUInt16LE(1, 26);
  out.writeUInt16LE(24, 28);
  out.writeUInt32LE(stride * height, 34);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const s = (y * width + x) * 4, d = 54 + (height - 1 - y) * stride + x * 3;
    out.set([rgba[s + 2], rgba[s + 1], rgba[s]], d);
  }
  return out;
}

const dir = path.join(__dirname, '..', 'build');
const icon = render(512, 512, [roundRect(16, 16, 480, 480, 108, BG), ...bars(256, 256, 340)]);
fs.writeFileSync(path.join(dir, 'icon.png'), png(512, 512, icon));
const side = render(164, 314, [() => BG, ...bars(82, 157, 100)]);
fs.writeFileSync(path.join(dir, 'installerSidebar.bmp'), bmp(164, 314, side));
