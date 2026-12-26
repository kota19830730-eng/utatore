// node tools/test_tunes.js … 曲データ（楽譜と照合）と 採点（作った歌声の波を 本物の YIN に通す）
const T = require('../js/tunes.js'), P = require('../js/pitch.js');
let bad = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'NG   ') + n + (x ? '  ' + x : '')); if (!c) bad++; };
const by = id => T.TUNES.find(t => t.id === id);
// 楽譜（音の番号と 8分の数）
const SC = {
  furusato: [67, 'G4:2 G4:2 G4:2 A4:3 B4:1 A4:2 B4:2 B4:2 C5:2 D5:4', 'C5:2 D5:2 E5:2 B4:3 C5:1 B4:2 A4:2 A4:2 F#4:2 G4:4', 'A4:1 G4:1 A4:2 D4:2 G4:1 A4:1 B4:2 B4:2 C5:1 B4:1 C5:3 E5:1 D5:1 C5:1 B4:2', 'D5:2 D5:2 D5:2 G4:3 A4:1 B4:2 C5:2 C5:2 A4:2 G4:4'],
  haruga: [60, 'G4:2 E4:1 F4:1 G4:2 A4:2 G4:2 E4:1 F4:1 G4:2 C5:2', 'A4:2 G4:2 E4:3 C4:1 D4:6', 'G4:2 A4:1 G4:1 E4:2 G4:2 C5:2 D5:1 C5:1 A4:2 C5:2', 'G4:2 E5:2 D5:3 G4:1 C5:6'],
  ogawa: [60, 'E4:2 G4:2 A4:2 G4:2 E4:2 G4:2 C5:2 C5:2 A4:2 A4:2 G4:2 E4:2 C4:2 D4:2 E4:2', 'E4:2 G4:2 A4:2 G4:2 E4:2 G4:2 C5:2 C5:2 A4:2 A4:2 G4:2 E4:2 D4:2 E4:2 C4:2', 'D4:2 E4:2 D4:2 G4:2 A4:2 A4:2 G4:2 A4:2 C5:2 C5:2 B4:2 A4:2 G4:2 G4:2 E4:2', 'E4:2 G4:2 A4:2 G4:2 E4:2 G4:2 C5:2 C5:2 A4:2 A4:2 G4:2 E4:2 D4:2 E4:2 C4:2'],
  kira: [60, 'C4:2 C4:2 G4:2 G4:2 A4:2 A4:2 G4:4', 'F4:2 F4:2 E4:2 E4:2 D4:2 D4:2 C4:4', 'G4:2 G4:2 F4:2 F4:2 E4:2 E4:2 D4:4', 'G4:2 G4:2 F4:2 F4:2 E4:2 E4:2 D4:4', 'C4:2 C4:2 G4:2 G4:2 A4:2 A4:2 G4:4', 'F4:2 F4:2 E4:2 E4:2 D4:2 D4:2 C4:4'] };
const num = s => { const m = /([A-G])(#?)(\d)/.exec(s); return { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1]] + (m[2] ? 1 : 0) + 12 * (+m[3] + 1); };
for (const id in SC) by(id).ph.forEach((p, i) => { const a = T.notes(p).notes.map(n => (n.m + SC[id][0]) + ':' + (n.e - n.s) * 2).join(' '), b = SC[id][i + 1].split(' ').map(x => num(x) + ':' + x.split(':')[1]).join(' '); ok('楽譜 ' + id + ' ' + (i + 1), a === b, a === b ? '' : a + ' / ' + b); });
T.TUNES.forEach(t => { t.ph.forEach((p, i) => { const q = T.notes(p); ok('小節 ' + t.id + (i + 1), q.beats % t.bar === 0 && q.notes.every(n => n.w), q.beats + '拍'); }); });
// 歌声
const SR = 48000;
function sing(ns, o) {
  const N = Math.ceil((ns[ns.length - 1].e + 1) * SR), x = new Float32Array(N); let ph = 0, cur = null;
  let seed = 1; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5;
  for (let i = 0; i < N; i++) {
    const t = i / SR - o.lag, n = ns.find(n => t >= n.s && t < n.e - 0.03);
    x[i] = rnd() * 0.006;
    if (n && !o.silent) {
      const k = ns.indexOf(n), tgt = n.m + (o.off || 0) + (o.wrong && o.wrong[k] || 0);
      cur = cur == null ? tgt - 1 : cur + (tgt - cur) * (1 - Math.exp(-1 / (SR * 0.035)));
      const f = P.toHz(cur + (o.oct || 0) + 0.2 * Math.sin(t * 34)); ph += f / SR;
      for (let h = 1; h <= 6; h++) x[i] += 0.12 / h * Math.sin(2 * Math.PI * ph * h);
    }
    const bt = i / SR; if (o.click && (bt % o.click) < 0.02) x[i] += rnd() * 0.5 * (1 - (bt % o.click) / 0.02);
  }
  const fr = []; for (let i = 2048; i < N; i += SR * 0.04) { const r = P.detect(x.subarray(i - 2048, i), SR); fr.push({ t: i / SR - 1024 / SR, m: r && r.clarity >= 0.85 ? P.toMidi(r.hz) : null }); }
  return fr;
}
let tot = 0, right = 0, lagErr = 0;
T.TUNES.forEach(t => [45, 52, 60, 67].forEach(base => t.ph.forEach((p, i) => {
  const b = 60 / t.bpm, tn = T.tonic(t, base, 0), ns = T.notes(p).notes.map(n => ({ m: n.m + tn, s: n.s * b, e: n.e * b }));
  [0.05, 0.2, 0.35].forEach(lag => { const r = T.judge(ns, sing(ns, { lag, click: b }), 0.15); tot += r.n; right += r.ok; lagErr = Math.max(lagErr, Math.abs(r.lag - lag)); });
})));
ok('正しく歌う（声 4 種・おくれ 3 種・拍の音あり）', right / tot > 0.98, right + '/' + tot + ' 最大の時間の読みちがい ' + lagErr.toFixed(2));
let w = 0, wr = 0, fa = 0, fn = 0, sh = 0, shN = 0, sil = 0, hs = 0, hsN = 0;
T.TUNES.forEach(t => t.ph.forEach((p, i) => {
  const b = 60 / t.bpm, tn = T.tonic(t, 55, 0), ns = T.notes(p).notes.map(n => ({ m: n.m + tn, s: n.s * b, e: n.e * b }));
  const k = (i * 3 + 2) % ns.length, r = T.judge(ns, sing(ns, { lag: .2, click: b, wrong: { [k]: i % 2 ? 1 : -1 } }), .15);
  w++; if (r.res[k].r === (i % 2 ? 'hi' : 'lo')) wr++; r.res.forEach((x, j) => { if (j !== k) { fn++; if (x.r !== 'ok') fa++; } });
  const q = T.judge(ns, sing(ns, { lag: .2, click: b, off: -3 }), .15); shN++; if (q.shift === -3) sh++;
  const h = T.judge(ns, sing(ns, { lag: .2, click: b, off: -1 }), .15); hsN += h.n; hs += h.ok;
  sil += T.judge(ns, sing(ns, { lag: .2, click: b, silent: 1 }), .15).ok;
}));
ok('1 音だけ半音まちがい → その音が分かる', wr === w, wr + '/' + w);
ok('そのとき ほかの音を まちがい扱いしない', fa / fn < 0.03, fa + '/' + fn);
ok('全体に 3 半音低い → 分かる', sh >= shN * 0.8, sh + '/' + shN);
ok('ずっと半音低い → 合ったことに しない', hs / hsN < 0.12, hs + '/' + hsN);
ok('声なし（拍の音だけ）→ 0', sil === 0, '' + sil);
console.log(bad ? 'NG ' + bad : 'ALL OK'); process.exit(bad ? 1 : 0);
