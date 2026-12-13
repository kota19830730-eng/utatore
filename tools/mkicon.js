// アイコンを 作る: node tools/mkicon.js → assets/icon-512.png, icon-192.png
// 依存なし（zlib だけ）。黄（#e4ff3c）の 地に、黒い 声の 線と 黒い 点（v0.5 スポーツ計測）。
const zlib = require('zlib'), fs = require('fs'), path = require('path');

function crc32(buf) {
  let c, crc = ~0;
  for (let i = 0; i < buf.length; i++) {
    c = (crc ^ buf[i]) & 255;
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return ~crc >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(w, h, rgba) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 4 + 1)] = 0; rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4); }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

// 声の 線（0〜1 の 座標）：下から 上がって 行きすぎ、帯に おさまる
function lineY(t) {
  const rise = 1 / (1 + Math.exp(-(t - 0.3) * 14));
  const over = 0.16 * Math.exp(-Math.pow((t - 0.42) / 0.11, 2));
  const wob = 0.022 * Math.sin(t * 34) * (t > 0.55 ? 1 : 0);
  return 0.74 - 0.24 * rise - over + wob;
}
const PTS = [];
for (let i = 0; i <= 400; i++) { const t = i / 400; PTS.push([0.16 + t * 0.6, lineY(t)]); }
const END = PTS[PTS.length - 1];

function distLine(x, y) {
  let best = 9;
  for (let i = 0; i < PTS.length; i++) { const dx = x - PTS[i][0], dy = y - PTS[i][1]; const d = dx * dx + dy * dy; if (d < best) best = d; }
  return Math.sqrt(best);
}
function mix(a, b, k) { return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]; }
function cov(d, r, px) { return Math.max(0, Math.min(1, (r - d) / px + 0.5)); }

function colorAt(x, y, px) {
  let c = [228, 255, 60];                                           // 地（黄）
  if (y > 0.44 && y < 0.56) c = [204, 230, 48];                       // 合ってる 帯
  [0.2, 0.32, 0.68, 0.8].forEach(function (gy) { if (Math.abs(y - gy) < 0.003) c = mix(c, [12, 12, 12], 0.16); });
  c = mix(c, [12, 12, 12], cov(distLine(x, y), 0.03, px));          // 声の 線（黒）
  const dd = Math.hypot(x - END[0], y - END[1]);
  c = mix(c, [228, 255, 60], cov(dd, 0.092, px));                     // 点の まわりを あける
  c = mix(c, [12, 12, 12], cov(dd, 0.066, px));                   // 点
  return c;
}

function render(size) {
  const buf = Buffer.alloc(size * size * 4), px = 1 / size, S = 3;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let r = 0, g = 0, b = 0;
    for (let sy = 0; sy < S; sy++) for (let sx = 0; sx < S; sx++) {
      const c = colorAt((x + (sx + 0.5) / S) / size, (y + (sy + 0.5) / S) / size, px);
      r += c[0]; g += c[1]; b += c[2];
    }
    const o = (y * size + x) * 4;
    buf[o] = Math.round(r / (S * S)); buf[o + 1] = Math.round(g / (S * S)); buf[o + 2] = Math.round(b / (S * S)); buf[o + 3] = 255;
  }
  return png(size, size, buf);
}

const dir = path.resolve(__dirname, '..', 'assets');
fs.mkdirSync(dir, { recursive: true });
[512, 192].forEach(function (s) { fs.writeFileSync(path.join(dir, 'icon-' + s + '.png'), render(s)); console.log('ok icon-' + s + '.png'); });
