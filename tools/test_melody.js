// node tools/test_melody.js [-v]：曲からメロディを聞き取る計算の検査（作った音で）
// メロディ（歌声ふう：倍音＋ビブラート）＋伴奏（和音・ベース）＋雑音をまぜ、聞き取ったバーが正しいかを数える。
const M = require('../js/melody.js');
const V = process.argv.indexOf('-v') >= 0;
const SR = 48000, N = 8192, HOP = Math.round(SR * 0.04);
let bad = 0;
function ok(name, cond, info) { if (!cond) bad++; console.log((cond ? 'ok  ' : 'NG  ') + name + (info ? '  ' + info : '')); }
function hz(m) { return 440 * Math.pow(2, (m - 69) / 12); }
let seed = 7; function rnd() { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; }

// メロディ：[音, 拍] のならび（0＝休み）。1拍 0.4 秒
const TUNE = [[64, 1], [64, 1], [65, 1], [67, 1], [67, 1], [65, 1], [64, 1], [62, 1], [60, 1], [60, 1], [62, 1], [64, 1], [64, 1.5], [62, .5], [62, 2], [0, 1],
  [64, 1], [64, 1], [65, 1], [67, 1], [67, 1], [65, 1], [64, 1], [62, 1], [60, 1], [60, 1], [62, 1], [64, 1], [62, 1.5], [60, .5], [60, 2], [0, 1],
  [69, 1], [67, 1], [72, 2], [71, 1], [69, 1], [67, 2], [65, 1], [64, 1], [62, 1], [67, 1], [60, 3], [0, 1]];
const CHORDS = [[48, 55, 60, 64], [43, 55, 59, 62], [45, 57, 60, 64], [41, 53, 57, 60]];   // 2 秒ごと
const BEAT = 0.4;

function synth(o) {
  const total = TUNE.reduce(function (a, x) { return a + x[1]; }, 0) * BEAT;
  const len = Math.round(total * SR) + N, buf = new Float32Array(len), truth = [];
  let t0 = 0, ph = [0, 0, 0, 0, 0, 0, 0, 0];
  TUNE.forEach(function (x) { truth.push({ t0: t0, t1: t0 + x[1] * BEAT, m: x[0] }); t0 += x[1] * BEAT; });
  let ni = 0, vph = 0;
  const cph = new Float64Array(8 * 4);
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    while (ni < truth.length - 1 && t >= truth[ni].t1) ni++;
    const note = truth[ni];
    let s = 0;
    if (note.m && t < note.t1) {
      const e = t - note.t0, env = Math.min(1, e / 0.03) * Math.min(1, (note.t1 - t) / 0.03);
      const scoop = -0.6 * Math.exp(-e / 0.05);                          // 出だしの しゃくり
      const vib = e > 0.25 ? 0.25 * Math.sin(2 * Math.PI * 5.5 * e) : 0;  // ビブラート ±25 セント
      const f = hz(note.m + o.shift + scoop + vib + o.detune);
      vph += 2 * Math.PI * f / SR;
      const hs = o.thin ? [0.15, 1, 0.8, 0.6, 0.35, 0.2] : [1, 0.7, 0.5, 0.35, 0.2, 0.12];   // thin＝小さいスピーカー（基音が弱い）
      for (let h = 0; h < hs.length; h++) s += hs[h] * Math.sin(vph * (h + 1));
      s *= env * o.lead;
    }
    // 伴奏：和音（ピアノふう・のびて消える）とベース
    const ch = CHORDS[Math.floor(t / 2) % CHORDS.length], ce = (t % 1), cenv = Math.exp(-ce * 2.2);
    let acc = 0;
    for (let k = 0; k < ch.length; k++) {
      const f = hz(ch[k] + o.detune);
      for (let h = 0; h < 4; h++) { const idx = k * 4 + h; cph[idx] += 2 * Math.PI * f * (h + 1) / SR; acc += Math.sin(cph[idx]) * (k === 0 ? (o.thin ? 0.2 : 0.9) : 0.5) / (h + 1); }
    }
    s += acc * cenv * o.acc;
    s += (rnd() - 0.5) * o.noise;
    // ドラムふう：0.4 秒ごとの短い雑音
    if ((t % BEAT) < 0.02) s += (rnd() - 0.5) * o.acc * 1.5;
    buf[i] = s * 0.12;
  }
  return { buf: buf, truth: truth, total: total };
}

function run(name, o, need) {
  const s = synth(o), L = new M.Learner(SR);
  for (let end = N; end <= s.buf.length; end += HOP) L.push(s.buf.subarray(end - N, end), end / SR);
  const g = L.build();
  // 正しさ：20ms ごとに、本物の音があるところでバーが同じ音（オクターブは問わない）か
  let has = 0, hit = 0, exact = 0, restN = 0, restFalse = 0;
  for (let t = 0.05; t < s.total; t += 0.02) {
    const tr = s.truth.filter(function (x) { return t >= x.t0 + 0.06 && t < x.t1 - 0.06; })[0];
    const gs = M.at(g.notes, t, 0);
    if (tr && tr.m) {
      has++;
      if (gs.some(function (x) { return Math.abs(M.diff(tr.m + o.shift, x.m)) < 0.5; })) hit++;
      if (gs.some(function (x) { return x.m === tr.m + o.shift; })) exact++;
    } else if (tr && !tr.m) { restN++; if (gs.length) restFalse++; }
  }
  const acc = hit / has, ex = exact / has, fr = restN ? restFalse / restN : 0;
  ok(name, acc >= need, 'バー ' + g.notes.length + '本  音が合う ' + Math.round(acc * 100) + '%（オクターブも同じ ' + Math.round(ex * 100) + '%）  休みに出たバー ' + Math.round(fr * 100) + '%  tune ' + g.tune.toFixed(1));
  if (V) console.log(g.notes.map(function (x) { return x.t0.toFixed(2) + '-' + x.t1.toFixed(2) + ':' + x.m; }).join(' '));
  return g;
}

const base = { shift: 0, detune: 0, lead: 1, acc: 0.5, noise: 0.05, thin: false };
run('歌がはっきり（伴奏は半分）', base, 0.9);
run('歌と伴奏が同じ大きさ', Object.assign({}, base, { acc: 1 }), 0.8);
run('伴奏のほうが大きい', Object.assign({}, base, { acc: 1.5 }), 0.6);
run('小さいスピーカー（基音が弱い）', Object.assign({}, base, { thin: true, acc: 0.7 }), 0.8);
run('1オクターブ高い歌', Object.assign({}, base, { shift: 12, acc: 0.7 }), 0.85);
run('チューニングが 30 セント高い曲', Object.assign({}, base, { detune: 0.3, acc: 0.7 }), 0.85);
const g = run('雑音が多い', Object.assign({}, base, { noise: 0.6, acc: 0.7 }), 0.75);

// 保存の形・その時こくのバー・オクターブをまたぐ ちがい
const p = M.pack(g), u = M.unpack(p);
ok('pack/unpack', u.length === g.notes.length && u.every(function (x, i) { return x.m === g.notes[i].m && Math.abs(x.t0 - g.notes[i].t0) < 0.006; }));
ok('diff オクターブ', M.diff(48.2, 60) > 0.19 && M.diff(48.2, 60) < 0.21 && Math.abs(M.diff(71.6, 60) + 0.4) < 1e-9);
ok('at', M.at([{ t0: 1, t1: 2, m: 60 }, { t0: 2.5, t1: 3, m: 62 }], 2.2, 0.12).length === 0 && M.at([{ t0: 1, t1: 2, m: 60 }, { t0: 2.5, t1: 3, m: 62 }], 2.45, 0.12)[0].m === 62);
// 無音
const L0 = new M.Learner(SR); for (let i = 0; i < 100; i++) L0.push(new Float32Array(N), i * 0.04);
ok('無音ではバーなし', L0.build().notes.length === 0);
console.log(bad ? 'NG ' + bad : 'ALL OK');
process.exit(bad ? 1 : 0);
