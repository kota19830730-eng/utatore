// 高さを はかる 部品の 検査：機械で 作った 音（正解が わかって いる）で ずれを セントで 出す
// 使い方: node tools/test_pitch.js
const P = require('../js/pitch.js');
const N = 2048;
let fails = 0, worst = 0, count = 0;
function rnd(seed) { let s = seed; return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296 - 0.5; }; }
// 声に 近い 音：倍音 6つ（高い 倍音ほど 小さい）＋雑音
function voice(hz, sr, opts) {
  opts = opts || {};
  const b = new Float32Array(N), r = rnd(Math.round(hz * 7));
  const amps = opts.amps || [1, 0.6, 0.45, 0.3, 0.2, 0.1];
  for (let i = 0; i < N; i++) {
    let v = 0;
    for (let k = 0; k < amps.length; k++) v += amps[k] * Math.sin(2 * Math.PI * hz * (k + 1) * i / sr + k);
    b[i] = (opts.gain || 0.2) * v / 2 + (opts.noise || 0) * r();
  }
  return b;
}
function cents(a, b) { return 1200 * Math.log(a / b) / Math.LN2; }
function check(name, hz, sr, opts, tol) {
  const r = P.detect(voice(hz, sr, opts), sr);
  count++;
  if (!r) { fails++; console.log('FAIL ' + name + ' ' + hz.toFixed(1) + 'Hz: 声なしと 出た'); return; }
  const c = Math.abs(cents(r.hz, hz));
  worst = Math.max(worst, c);
  if (c > tol) { fails++; console.log('FAIL ' + name + ' ' + hz.toFixed(1) + 'Hz → ' + r.hz.toFixed(1) + 'Hz（' + c.toFixed(1) + ' セント）'); }
}
[44100, 48000].forEach(function (sr) {
  // 82Hz（男の人の 低い ミ）〜 880Hz（子どもの 高い ラ）を 半音の 1/3 ずつ
  for (let m = 40; m <= 81; m += 1 / 3) {
    const hz = P.toHz(m);
    check('きれいな 声 ' + sr, hz, sr, {}, 5);
    check('雑音 入り ' + sr, hz, sr, { noise: 0.04 }, 10);
    check('基音が 弱い ' + sr, hz, sr, { amps: [0.3, 1, 0.8, 0.5, 0.3, 0.2] }, 10);
    check('小さい 声 ' + sr, hz, sr, { gain: 0.03 }, 5);
  }
});
// 声が ない とき：無音・雑音だけ → null
const silent = new Float32Array(N);
if (P.detect(silent, 48000)) { fails++; console.log('FAIL 無音で 高さが 出た'); }
const r0 = rnd(5), noise = new Float32Array(N);
for (let i = 0; i < N; i++) noise[i] = 0.2 * r0();
const rn = P.detect(noise, 48000);
if (rn && rn.clarity > 0.9) { fails++; console.log('FAIL 雑音だけで はっきり 高さが 出た ' + rn.hz.toFixed(1)); }
// ちがい（オクターブは 同じ）
[[60, 60, 0], [72, 60, 0], [48.5, 60, 0.5], [61, 60, 1], [59, 60, -1], [66, 60, -6], [65.9, 60, 5.9]].forEach(function (t) {
  const g = P.diff(t[0], t[1]);
  if (Math.abs(g - t[2]) > 1e-6) { fails++; console.log('FAIL diff ' + t.join(',') + ' → ' + g); }
});
console.log(count + ' 音・いちばん 大きい ずれ ' + worst.toFixed(2) + ' セント・' + (fails ? fails + ' failure(s)' : 'ALL OK'));
process.exit(fails ? 1 : 0);
