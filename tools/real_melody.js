// node tools/real_melody.js <ADC2004 のフォルダ> [melody.js の場所] [-v] [-phone]
// 本物の曲（研究用の公開データ ADC2004：20 曲・メロディの正解つき）でガイドバーの出来を数える。
// データはリポジトリに入れない（http://labrosa.ee.columbia.edu/projects/melody/adc2004_full_set.zip）。
// -phone＝小さいスピーカーとマイクのまね（低い音を切る・雑音を足す）
const fs = require('fs'), path = require('path');
const dir = process.argv[2];
const args = process.argv.slice(3);
const V = args.indexOf('-v') >= 0, PHONE = args.indexOf('-phone') >= 0;
const modPath = args.filter(function (a) { return a[0] !== '-'; })[0] || path.join(__dirname, '../js/melody.js');
const M = require(path.resolve(modPath));
if (process.env.MP) Object.assign(M.P, JSON.parse(process.env.MP));   // 重みを変えて試す：MP='{"SHORT":0.2}'
const N = 8192;

function readWav(f) {
  const b = fs.readFileSync(f);
  let p = 12, sr = 44100, ch = 1, data = null;
  while (p + 8 <= b.length) {
    const id = b.toString('ascii', p, p + 4), len = b.readUInt32LE(p + 4);
    if (id === 'fmt ') { ch = b.readUInt16LE(p + 10); sr = b.readUInt32LE(p + 12); }
    if (id === 'data') { data = b.subarray(p + 8, Math.min(b.length, p + 8 + len)); break; }
    p += 8 + len + (len & 1);
  }
  const n = Math.floor(data.length / 2 / ch), out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = data.readInt16LE(i * 2 * ch) / 32768;
  return { sr: sr, x: out };
}
let seed = 3; function rnd() { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; }
function phone(x, sr) {   // 2回の高域通過（約 350Hz）＋雑音
  const a = 1 / (1 + 2 * Math.PI * 350 / sr);
  for (let pass = 0; pass < 2; pass++) { let py = 0, px = 0; for (let i = 0; i < x.length; i++) { const y = a * (py + x[i] - px); px = x[i]; py = y; x[i] = y; } }
  for (let i = 0; i < x.length; i++) x[i] += (rnd() - 0.5) * 0.01;
}
function readRef(f) {
  return fs.readFileSync(f, 'utf8').split(/\r?\n/).map(function (l) { const a = l.trim().split(/\s+/); return a.length >= 2 ? { t: +a[0], m: +a[1] > 0 ? 69 + 12 * Math.log2(+a[1] / 440) : null } : null; }).filter(Boolean);
}
// 正解を半音のバーにしたときの本数（＝人が歌うのに ちょうどいい細かさの めやす）
function idealBars(ref) {
  const out = []; let cur = null;
  ref.forEach(function (r) {
    if (r.m == null) { if (cur && r.t - cur.t1 > 0.12) { out.push(cur); cur = null; } return; }
    if (cur && Math.abs(r.m - cur.m) <= 0.7) { cur.t1 = r.t; return; }
    if (cur) out.push(cur);
    cur = { t0: r.t, t1: r.t, m: Math.round(r.m) };
  });
  if (cur) out.push(cur);
  return out.filter(function (x) { return x.t1 - x.t0 >= 0.14; });
}
function med(a) { if (!a.length) return 0; const s = a.slice().sort(function (x, y) { return x - y; }); return s[Math.floor(s.length / 2)]; }

const files = fs.readdirSync(dir).filter(function (f) { return /\.wav$/.test(f); }).sort();
const tot = { pt: 0, pg: 0, bars: 0, ideal: 0, sec: 0, hit: 0, has: 0, restF: 0, rest: 0, jump: 0, short: 0 };
console.log('曲          秒   バー (めやす)  1秒あたり  長さの中央  0.3秒より短い  大きなとび  音が合う  休みに出た');
files.forEach(function (f) {
  const w = readWav(path.join(dir, f)), ref = readRef(path.join(dir, f.replace('.wav', 'REF.txt')));
  if (PHONE) phone(w.x, w.sr);
  const hop = Math.round(w.sr * 0.04), L = new M.Learner(w.sr);
  for (let end = N; end <= w.x.length; end += hop) L.push(w.x.subarray(end - N, end), end / w.sr);
  const g = L.build(), notes = g.notes, sec = w.x.length / w.sr;
  let has = 0, hit = 0, rest = 0, restF = 0;
  ref.forEach(function (r) {
    const gs = M.at(notes, r.t, 0.05);
    if (r.m != null) { has++; if (gs.some(function (x) { return Math.abs(M.diff(r.m, x.m)) <= 0.7; })) hit++; }
    else { rest++; if (M.at(notes, r.t, 0).length) restF++; }
  });
  // バーの時間のうち、正解と同じ音だった割合（まちがったバーを歌わされない か）
  let pt = 0, pg = 0;
  ref.forEach(function (r) { const gs = M.at(notes, r.t, 0); if (!gs.length) return; pt++; if (r.m != null && Math.abs(M.diff(r.m, gs[0].m)) <= 0.7) pg++; });
  tot.pt += pt; tot.pg += pg;
  let jump = 0, short = 0;
  for (let i = 0; i < notes.length; i++) {
    if (notes[i].t1 - notes[i].t0 < 0.3) short++;
    if (i && notes[i].t0 - notes[i - 1].t1 < 0.3 && Math.abs(notes[i].m - notes[i - 1].m) > 7) jump++;
  }
  const ideal = idealBars(ref).length;
  const lens = notes.map(function (x) { return x.t1 - x.t0; });
  console.log((f.replace('.wav', '') + '            ').slice(0, 11) + ('   ' + Math.round(sec)).slice(-3) + ('     ' + notes.length).slice(-6) + (' (' + ideal + ')      ').slice(0, 8) + ('      ' + (notes.length / sec).toFixed(1)).slice(-8) + ('        ' + med(lens).toFixed(2)).slice(-11) + ('          ' + short).slice(-12) + ('          ' + jump).slice(-12) + ('       ' + Math.round(hit / has * 100) + '%').slice(-10) + ('       ' + Math.round(rest ? restF / rest * 100 : 0) + '%').slice(-10) + (g.vocal ? ' 歌' : ' 　') + '  正しいバー ' + Math.round(pt ? pg / pt * 100 : 0) + '%');
  if (V) console.log(notes.map(function (x) { return x.t0.toFixed(2) + '-' + x.t1.toFixed(2) + ':' + x.m; }).join(' '));
  tot.bars += notes.length; tot.ideal += ideal; tot.sec += sec; tot.hit += hit; tot.has += has; tot.rest += rest; tot.restF += restF; tot.jump += jump; tot.short += short;
});
console.log('合計 バー ' + tot.bars + '（めやす ' + tot.ideal + '）  1秒あたり ' + (tot.bars / tot.sec).toFixed(2) + '  0.3秒より短い ' + Math.round(tot.short / tot.bars * 100) + '%  大きなとび ' + tot.jump + '  音が合う ' + Math.round(tot.hit / tot.has * 100) + '%  休みに出た ' + Math.round(tot.restF / tot.rest * 100) + '%  正しいバー ' + Math.round(tot.pg / tot.pt * 100) + '%');
