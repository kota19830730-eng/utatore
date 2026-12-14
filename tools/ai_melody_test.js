// node tools/ai_melody_test.js <ADC2004 のフォルダ> <rmvpe.onnx か fcpe.onnx> [-phone] [thr=0.35] [-v]
// 学習ずみモデル（RMVPE・FCPE）で ADC2004 の 20 曲を聞き取り、melody.js と同じ数え方で比べる（docs/v0.9AIで聞き取る調べメモ.md）。
// 要るもの：作業用フォルダで npm install onnxruntime-node（リポジトリには入れない）。モデルの取ってくる所はメモに。
const fs = require('fs'), path = require('path');
const ort = require('onnxruntime-node');
const root = path.join(__dirname, '..') + '/';
const M = require(root + 'js/melody.js');
if (process.env.MP) Object.assign(M.P, JSON.parse(process.env.MP));
const FC = /fcpe/.test(process.argv[3]);
const CENTS = []; for (let k = 0; k < 360; k++) CENTS.push(FC ? 1200 * Math.log2(3.27) + k * (1200 * Math.log2(197.55) - 1200 * Math.log2(3.27)) / 359 : 1997.3794084376191 + 20 * k);
const MED = +(process.env.MED || 5), NOSIMP = !!process.env.NOSIMP;
const dir = process.argv[2], modelPath = process.argv[3];
const args = process.argv.slice(4);
const PHONE = args.indexOf('-phone') >= 0, ROOMSIM = args.indexOf('-room') >= 0, V = args.indexOf('-v') >= 0;
const THR = +((args.filter(function (a) { return /^thr=/.test(a); })[0] || 'thr=0.03').slice(4));

function readWav(f) { const b = fs.readFileSync(f); let p = 12, sr = 44100, data = null; while (p + 8 <= b.length) { const id = b.toString('ascii', p, p + 4), len = b.readUInt32LE(p + 4); if (id === 'fmt ') sr = b.readUInt32LE(p + 12); if (id === 'data') { data = b.subarray(p + 8, Math.min(b.length, p + 8 + len)); break; } p += 8 + len + (len & 1); } const n = Math.floor(data.length / 2), out = new Float32Array(n); for (let i = 0; i < n; i++) out[i] = data.readInt16LE(i * 2) / 32768; return { sr: sr, x: out }; }
function readRef(f) { return fs.readFileSync(f, 'utf8').split(/\r?\n/).map(function (l) { const a = l.trim().split(/\s+/); return a.length >= 2 ? { t: +a[0], m: +a[1] > 0 ? 69 + 12 * Math.log2(+a[1] / 440) : null } : null; }).filter(Boolean); }
let seed = 3; function rnd() { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; }
function phone(x, sr) { const a = 1 / (1 + 2 * Math.PI * 350 / sr); for (let pass = 0; pass < 2; pass++) { let py = 0, px = 0; for (let i = 0; i < x.length; i++) { const y = a * (py + x[i] - px); px = x[i]; py = y; x[i] = y; } } for (let i = 0; i < x.length; i++) x[i] += (rnd() - 0.5) * 0.01; }
// -room＝スマホのスピーカーから鳴らして同じスマホのマイクで聞く、のきびしいまね
//   スピーカー（500Hz より下はほぼ出ない・大きくすると音がつぶれる）→ 部屋のひびき → マイクの雑音
function hp2(x, sr, fc) { const w = Math.tan(Math.PI * fc / sr), q = Math.SQRT1_2, n = 1 / (1 + w / q + w * w), b0 = n, b1 = -2 * n, b2 = n, a1 = 2 * (w * w - 1) * n, a2 = (1 - w / q + w * w) * n; let x1 = 0, x2 = 0, y1 = 0, y2 = 0; for (let i = 0; i < x.length; i++) { const y = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = x[i]; y2 = y1; y1 = y; x[i] = y; } }
const ROOM = +(process.env.ROOM || 0.5), DRIVE = +(process.env.DRIVE || 3), SNR = +(process.env.SNR || 40);
function speaker(x, sr) {
  hp2(x, sr, 500); hp2(x, sr, 500);
  let pk = 0; for (let i = 0; i < x.length; i++) pk = Math.max(pk, Math.abs(x[i]));
  const g = DRIVE / (pk || 1), d = Math.tanh(DRIVE);
  for (let i = 0; i < x.length; i++) x[i] = Math.tanh(x[i] * g) / d * 0.5;
}
function room(x) {   // 16 kHz で：まばらな反射 400 本（0.5 秒で -60dB）＋雑音
  const taps = []; for (let k = 0; k < 400; k++) { const d = Math.floor(80 + rnd() * 8000); taps.push([d, (rnd() - 0.5) * 2 * Math.pow(10, -3 * d / 8000) * 0.12]); }
  const y = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) { let s = x[i]; for (let k = 0; k < taps.length; k++) { const j = i - taps[k][0]; if (j >= 0) s += x[j] * taps[k][1] * ROOM * 2; } y[i] = s; }
  let e = 0; for (let i = 0; i < y.length; i++) e += y[i] * y[i]; const nz = Math.sqrt(e / y.length) * Math.pow(10, -SNR / 20) * Math.sqrt(12);
  for (let i = 0; i < y.length; i++) y[i] += (rnd() - 0.5) * nz;
  return y;
}
const FUSE = !!process.env.FUSE;
function roomAt(x, sr) {   // room と同じ考えを元の速さで
  const taps = []; for (let k = 0; k < 400; k++) { const d = 80 + rnd() * 8000; taps.push([Math.floor(d * sr / 16000), (rnd() - 0.5) * 2 * Math.pow(10, -3 * d / 8000) * 0.12]); }
  const y = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) { let s = x[i]; for (let k = 0; k < taps.length; k++) { const j = i - taps[k][0]; if (j >= 0) s += x[j] * taps[k][1] * ROOM * 2; } y[i] = s; }
  let e = 0; for (let i = 0; i < y.length; i++) e += y[i] * y[i]; const nz = Math.sqrt(e / y.length) * Math.pow(10, -SNR / 20) * Math.sqrt(12);
  for (let i = 0; i < y.length; i++) y[i] += (rnd() - 0.5) * nz;
  return y;
}
// 16 kHz へ（窓つき sinc・低域通過 7.2 kHz）
function resample(x, sr) {
  const ratio = sr / 16000, n = Math.floor(x.length / ratio), out = new Float32Array(n), fc = 7200 / sr, H = 24;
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
// 360 本の salience → 高さ（MIDI）と強さ
function decode(sal, T) {
  const out = [];
  for (let t = 0; t < T; t++) {
    let bi = 0, bv = -1; const o = t * 360;
    for (let k = 0; k < 360; k++) if (sal[o + k] > bv) { bv = sal[o + k]; bi = k; }
    let s = 0, w = 0;
    for (let k = Math.max(0, bi - 4); k <= Math.min(359, bi + 4); k++) { s += sal[o + k] * CENTS[k]; w += sal[o + k]; }
    const hz = 10 * Math.pow(2, (s / w) / 1200);
    out.push({ t: t * 0.01 + (FC ? 0.005 : 0), m: bv >= THR ? 69 + 12 * Math.log2(hz / 440) : null, c: bv, raw: 69 + 12 * Math.log2(hz / 440) });
  }
  if (HYS) hysteresis(out, HYS);
  return out;
}
// HYS=0.1：THR をこえた所から、強さが HYS 以上で 高さがつながっている（1 半音以内）あいだは 歌っているとみなす
const HYS = +(process.env.HYS || 0);
function hysteresis(f, lo) {
  const n = f.length;
  for (let dir = 0; dir < 2; dir++) {
    for (let k = 0; k < n; k++) {
      const i = dir ? n - 1 - k : k, j = dir ? i + 1 : i - 1;
      if (f[i].m != null || j < 0 || j >= n || f[j].m == null) continue;
      if (f[i].c >= lo && Math.abs(f[i].raw - f[j].m) <= 1) f[i].m = f[i].raw;
    }
  }
}
// 高さの列 → バー（melody.js の build と同じ考え：中央値でならす → 半音のバー → simplify）
function bars(f0) {
  const n = f0.length, sm = new Array(n);
  for (let i = 0; i < n; i++) {
    if (f0[i].m == null) { sm[i] = null; continue; }
    const w = [];
    for (let k = -MED; k <= MED; k++) { const v = f0[i + k] && f0[i + k].m; if (v != null && Math.abs(v - f0[i].m) < 2.5) w.push(v); }
    w.sort(function (a, b) { return a - b; }); sm[i] = w[Math.floor(w.length / 2)];
  }
  const raw = []; let cur = null;
  for (let i = 0; i < n; i++) {
    const v = sm[i], t = f0[i].t;
    if (v == null) { if (cur && t - cur.t1 > M.P.GAP) { raw.push(cur); cur = null; } continue; }
    if (cur && Math.abs(v - cur.m) <= 0.7 && t - cur.t1 <= M.P.GAP) { cur.t1 = t; continue; }
    if (cur) raw.push(cur);
    cur = { t0: t, t1: t, m: Math.round(v) };
  }
  if (cur) raw.push(cur);
  raw.forEach(function (r) { r.t1 += 0.01; });
  const kept0 = raw.filter(function (x) { return x.t1 - x.t0 >= M.P.MIN_NOTE; });
  return NOSIMP ? kept0 : M.simplify(kept0);
  return M.simplify(raw.filter(function (x) { return x.t1 - x.t0 >= M.P.MIN_NOTE; }));
}

(async function () {
  const t0 = Date.now();
  const sess = await ort.InferenceSession.create(modelPath, { intraOpNumThreads: 4 });
  console.log('読みこみ ' + ((Date.now() - t0) / 1000).toFixed(1) + '秒  入力 ' + sess.inputNames + '  出力 ' + sess.outputNames + '  しきい ' + THR + (PHONE ? '  スマホのまね' : ''));
  const files = fs.readdirSync(dir).filter(function (f) { return /\.wav$/.test(f); }).sort();
  const tot = { bars: 0, pt: 0, pg: 0, has: 0, hit: 0, rest: 0, restF: 0, fr: 0, frOk: 0, frOkO: 0, sec: 0, cpu: 0 };
  console.log('曲           バー  正しいバー  ひろえた  休みに出た  ｜1コマごと 音が合う（オクターブ問わず／同じ）');
  for (const f of files) {
    const w = readWav(path.join(dir, f)), ref = readRef(path.join(dir, f.replace('.wav', 'REF.txt')));
    if (PHONE) phone(w.x, w.sr);
    let x;
    if (FUSE) {
      // FUSE=1：部屋のまねを元の速さでかけて、前の方式（アプリで同時に動く）でも聞き、AI のすきまを うめる
      if (ROOMSIM) { speaker(w.x, w.sr); w.x = roomAt(w.x, w.sr); }
      if (process.env.GAIN) for (let i = 0; i < w.x.length; i++) w.x[i] *= +process.env.GAIN;
      const hop = Math.round(w.sr * 0.04), L = new M.Learner(w.sr);
      for (let end = 8192; end <= w.x.length; end += hop) L.push(w.x.subarray(end - 8192, end), end / w.sr);
      w.old = L.build().notes;
      x = resample(w.x, w.sr);
    } else {
      if (ROOMSIM) speaker(w.x, w.sr);
      x = resample(w.x, w.sr);
      if (ROOMSIM) x = room(x);
    }
    if (process.env.GAIN && !FUSE) for (let i = 0; i < x.length; i++) x[i] *= +process.env.GAIN;   // 小さく録れたときのまね
    if (process.env.NORM) { let e = 0; for (let i = 0; i < x.length; i++) e += x[i] * x[i]; const g = +process.env.NORM / Math.sqrt(e / x.length || 1e-12); for (let i = 0; i < x.length; i++) x[i] *= g; }
    const c0 = Date.now();
    const r = await sess.run({ [sess.inputNames[0]]: new ort.Tensor('float32', x, [1, x.length]) });
    const cpu = (Date.now() - c0) / 1000;
    const out = r[sess.outputNames[0]], T = out.dims[1];
    const f0 = decode(out.data, T);
    let notes = process.env.APP ? M.fromF0(f0.map(function (q) { return { t: q.t, m: q.m }; })).notes : bars(f0);   // APP=1＝アプリと同じ作り方
    if (FUSE && process.env.FUSE !== 'none') notes = M.fill(notes, w.old, +(process.env.MINF || 0.3));
    // 1コマごと（正解がある所）
    let fr = 0, frOk = 0, frOkO = 0;
    ref.forEach(function (rr) { if (rr.m == null) return; const k = Math.round(rr.t / 0.01); if (!f0[k]) return; fr++; const m = f0[k].m; if (m != null && Math.abs(M.diff(m, rr.m)) <= 0.5) frOk++; if (m != null && Math.abs(m - rr.m) <= 0.5) frOkO++; });
    let pt = 0, pg = 0, has = 0, hit = 0, rest = 0, restF = 0;
    ref.forEach(function (rr) {
      const gs = M.at(notes, rr.t, 0);
      if (gs.length) { pt++; if (rr.m != null && Math.abs(M.diff(rr.m, gs[0].m)) <= 0.7) pg++; }
      if (rr.m != null) { has++; if (M.at(notes, rr.t, 0.05).some(function (q) { return Math.abs(M.diff(rr.m, q.m)) <= 0.7; })) hit++; }
      else { rest++; if (gs.length) restF++; }
    });
    console.log((f.replace('.wav', '') + '            ').slice(0, 12) + ('    ' + notes.length).slice(-5) + ('         ' + Math.round(pt ? pg / pt * 100 : 0) + '%').slice(-11) + ('       ' + Math.round(hit / has * 100) + '%').slice(-9) + ('        ' + Math.round(rest ? restF / rest * 100 : 0) + '%').slice(-11) + '  ｜ ' + Math.round(frOk / fr * 100) + '% / ' + Math.round(frOkO / fr * 100) + '%   計算 ' + cpu.toFixed(1) + '秒');
    if (V) console.log(notes.map(function (q) { return q.t0.toFixed(2) + '-' + q.t1.toFixed(2) + ':' + q.m; }).join(' '));
    tot.bars += notes.length; tot.pt += pt; tot.pg += pg; tot.has += has; tot.hit += hit; tot.rest += rest; tot.restF += restF; tot.fr += fr; tot.frOk += frOk; tot.frOkO += frOkO; tot.sec += w.x.length / w.sr; tot.cpu += cpu;
  }
  console.log('合計 バー ' + tot.bars + '  正しいバー ' + Math.round(tot.pg / tot.pt * 100) + '%  ひろえた ' + Math.round(tot.hit / tot.has * 100) + '%  休みに出た ' + Math.round(tot.restF / tot.rest * 100) + '%  ｜1コマごと ' + Math.round(tot.frOk / tot.fr * 100) + '% / ' + Math.round(tot.frOkO / tot.fr * 100) + '%  計算 ' + tot.cpu.toFixed(1) + '秒（曲 ' + tot.sec.toFixed(0) + '秒ぶん）');
})().catch(function (e) { console.error(e); process.exit(1); });
