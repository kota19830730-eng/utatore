/* うたトレ：AI（RMVPE）を裏で動かす Worker。画面の動きを止めないように、計算はここでする。
   受けとる：{ type:'init', parts:[URL…] }  → 端末にしまったファイルをつないでモデルを作る → { type:'ready' }
             { type:'run', id, sr, data:Float32Array, t0 } → 16kHz にして計算 → { type:'out', id, t0, f0:Float32Array（10ms ごと・歌っていない所は NaN）, ms }
   声や曲はどこにも送らない（ネットにつなぐのは、はじめの読みこみ＝ai.js だけ）。 */
'use strict';
importScripts('../vendor/ort/ort.wasm.min.js');
ort.env.wasm.wasmPaths = new URL('../vendor/ort/', self.location.href).href;
ort.env.wasm.numThreads = 1;          // GitHub Pages では処理を何本も同時に走らせられない
ort.env.wasm.proxy = false;

const SR = 16000;
const THR = 0.35;                     // 歌っているとみなす境目（docs/v0.9 メモ）
const CENTS = new Float32Array(360);
for (let k = 0; k < 360; k++) CENTS[k] = 1997.3794084376191 + 20 * k;
let sess = null;

function post(m, tr) { self.postMessage(m, tr || []); }

async function init(parts) {
  const bufs = [];
  let total = 0;
  for (const u of parts) {
    const r = await caches.match(u);
    if (!r) throw new Error('missing ' + u);
    const b = new Uint8Array(await r.arrayBuffer());
    bufs.push(b); total += b.length;
  }
  const all = new Uint8Array(total);
  let o = 0;
  for (let i = 0; i < bufs.length; i++) { all.set(bufs[i], o); o += bufs[i].length; bufs[i] = null; }
  sess = await ort.InferenceSession.create(all, { executionProviders: ['wasm'] });
}

// 16 kHz へ（窓つき sinc・低域通過 7.2 kHz）
function resample(x, sr) {
  if (sr === SR) return x;
  const ratio = sr / SR, n = Math.floor(x.length / ratio), out = new Float32Array(n), fc = 7200 / sr, H = 16;
  const taps = new Float32Array(2 * H + 1);
  if (Number.isInteger(ratio)) {
    // 3 倍（48kHz）など：係数は 1 回だけ作る
    let ws = 0;
    for (let j = -H; j <= H; j++) { const w = 0.5 + 0.5 * Math.cos(Math.PI * j / (H + 1)), s = j === 0 ? 2 * fc : Math.sin(2 * Math.PI * fc * j) / (Math.PI * j); taps[j + H] = s * w; ws += s * w; }
    for (let j = 0; j < taps.length; j++) taps[j] /= ws;
    for (let i = 0; i < n; i++) {
      const c = i * ratio; let s = 0;
      for (let j = -H; j <= H; j++) { const k = c + j; if (k >= 0 && k < x.length) s += x[k] * taps[j + H]; }
      out[i] = s;
    }
    return out;
  }
  for (let i = 0; i < n; i++) {
    const c = i * ratio, c0 = Math.floor(c); let s = 0, ws = 0;
    for (let k = c0 - H; k <= c0 + H; k++) {
      if (k < 0 || k >= x.length) continue;
      const d = k - c, w = 0.5 + 0.5 * Math.cos(Math.PI * d / (H + 1)), si = d === 0 ? 2 * fc : Math.sin(2 * Math.PI * fc * d) / (Math.PI * d);
      s += x[k] * si * w; ws += si * w;
    }
    out[i] = ws ? s / ws : 0;
  }
  return out;
}

// 音量をそろえる（v0.10）：このモデルは小さい音だと「歌っていない」と答えやすい。
// マイクは自動音量を切っているので、スマホのスピーカーの音は小さく入る（1/30 で拾える量が 30%→49%・docs/v0.10 メモ）。
const TARGET = 0.1, GMAX = 300;
function level(x) {
  let e = 0;
  for (let i = 0; i < x.length; i++) e += x[i] * x[i];
  const rms = Math.sqrt(e / (x.length || 1));
  if (rms < 1e-6) return { rms: rms, g: 1 };   // 無音はそのまま
  const g = Math.min(GMAX, TARGET / rms);
  for (let i = 0; i < x.length; i++) x[i] *= g;
  return { rms: rms, g: g };
}

async function run(m) {
  const c0 = performance.now();
  let x = resample(m.data, m.sr);
  if (x === m.data) x = new Float32Array(x);
  const lv = level(x);
  const r = await sess.run({ audio: new ort.Tensor('float32', x, [1, x.length]) });
  const sal = r.salience.data, T = r.salience.dims[1];
  const f0 = new Float32Array(T);
  for (let t = 0; t < T; t++) {
    let bi = 0, bv = -1; const o = t * 360;
    for (let k = 0; k < 360; k++) if (sal[o + k] > bv) { bv = sal[o + k]; bi = k; }
    if (bv < THR) { f0[t] = NaN; continue; }
    let s = 0, w = 0;
    for (let k = Math.max(0, bi - 4); k <= Math.min(359, bi + 4); k++) { s += sal[o + k] * CENTS[k]; w += sal[o + k]; }
    f0[t] = 69 + 12 * Math.log2(10 * Math.pow(2, s / w / 1200) / 440);
  }
  post({ type: 'out', id: m.id, t0: m.t0, f0: f0, ms: performance.now() - c0, rms: lv.rms }, [f0.buffer]);
}

self.onmessage = function (e) {
  const m = e.data;
  if (m.type === 'init') init(m.parts).then(function () { post({ type: 'ready' }); }, function (err) { post({ type: 'error', msg: String(err && err.message || err) }); });
  else if (m.type === 'run') {
    if (!sess) { post({ type: 'error', id: m.id, msg: 'not ready' }); return; }
    run(m).catch(function (err) { post({ type: 'error', id: m.id, msg: String(err && err.message || err) }); });
  }
};
