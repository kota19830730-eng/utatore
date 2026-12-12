// 曲に 合わせて 歌う 計算の 検査：機械で 作った 曲（ベース・和音・もとの 歌手・ドラム）＋ 口の 近くの 歌声 を まぜて 流す
// 使い方: node tools/test_song.js [-v]
const S = require('../js/song.js'), P = require('../js/pitch.js');
const SR = 48000, N = S.N, VERB = process.argv.indexOf('-v') >= 0;
let fails = 0;
function rnd(seed) { let s = seed; return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296 - 0.5; }; }

// 曲：キー（主音 key）で I–V–vi–IV。1つの 和音 2.4 秒。メロディは 音階の 音
const DEG = [0, 2, 4, 5, 7, 9, 11];
const PROG = [[0, 4, 7], [7, 11, 2], [9, 0, 4], [5, 9, 0]];
const MEL = [[4, 4, 2, 0, 2, 4], [2, 2, 4, 7, 7, 5], [4, 0, 9, 9, 11, 0], [9, 9, 7, 5, 4, 2]];   // 半音（主音から）・1音 0.4 秒
function make(opts) {
  const dur = opts.dur || 44, key = opts.key || 0, tuneC = opts.tune || 0, len = Math.floor(dur * SR);
  const out = new Float32Array(len), truth = new Float32Array(Math.ceil(dur * 20)), any = new Uint8Array(Math.ceil(dur * 20));   // 20 コマ/秒：歌って いる 高さ（0＝歌って いない）
  const r = rnd(7), tf = Math.pow(2, tuneC / 1200);
  const ph = {};
  function osc(id, hz, harm, t) { const p = (ph[id] = (ph[id] || 0) + 2 * Math.PI * hz / SR); let v = 0; for (let k = 0; k < harm.length; k++) v += harm[k] * Math.sin(p * (k + 1)); return v; }
  const userShift = opts.userShift || 0, userCents = opts.userCents || 0, userGain = opts.userGain == null ? 0.4 : opts.userGain;
  const rr = rnd(99);
  let randNote = 0;
  for (let i = 0; i < len; i++) {
    const t = i / SR, bar = Math.floor(t / 2.4) % 4, ch = PROG[bar];
    const ni = Math.floor((t % 2.4) / 0.4), into = (t % 0.4);
    let v = 0;
    if (!opts.noMusic) {
      v += 0.05 * osc('b', P.toHz(36 + key + ch[0]) * tf, [1, 0.5, 0.2], t);
      for (let k = 0; k < 3; k++) v += 0.022 * osc('p' + k, P.toHz(60 + key + ch[k] - (ch[k] > 7 ? 12 : 0)) * tf, [1, 0.5, 0.33, 0.25, 0.2, 0.16], t);
      // もとの 歌手（8 秒から・ビブラート）
      if (t > 8) { const env = Math.min(1, into / 0.03) * Math.min(1, (0.4 - into) / 0.05); v += 0.035 * env * osc('s', P.toHz(72 + key + MEL[bar][ni]) * tf * Math.pow(2, 0.2 * Math.sin(2 * Math.PI * 5.5 * t) / 12), [1, 0.7, 0.5, 0.35, 0.2, 0.1], t); }
      // ドラム（雑音）
      const bt = t % 0.6; if (bt < 0.05) v += 0.05 * r() * (1 - bt / 0.05);
    }
    // 歌う 人（12 秒から・1オクターブ 下・口の 近く＝大きい）。4小節 ごとに 1小節 休む
    const sing = t > 12 && (Math.floor(t / 2.4) % 5 !== 4) && userGain > 0;
    if (sing) {
      if (opts.random && into < 1 / SR) randNote = Math.round(rr() * 14);
      const note = opts.random ? 60 + key + randNote : 60 + key + MEL[bar][ni] + userShift;
      const hz = P.toHz(note + userCents / 100) * tf * Math.pow(2, 0.25 * Math.sin(2 * Math.PI * 5 * t + 1) / 12);
      const env = Math.min(1, into / 0.04) * Math.min(1, (0.4 - into) / 0.04);
      v += userGain * env * osc('u', hz, [1, 0.8, 0.6, 0.4, 0.3, 0.15, 0.1], t) / 2;
      any[Math.floor(t * 20)] = 1;
      if (into > 0.12 && into < 0.36) truth[Math.floor(t * 20)] = note + userCents / 100;
    }
    out[i] = v + 0.002 * r();
  }
  return { x: out, truth: truth, any: any, key: key };
}
function run(name, opts, want) {
  const m = make(opts), e = new S.Engine(SR);
  let voiced = 0, ok = 0, sung = 0, hit = 0, falseV = 0, quiet = 0, right = 0;
  let res = null;
  for (let pos = N; pos < m.x.length; pos += 2400) {   // 50ms ごと
    res = e.push(m.x.subarray(pos - N, pos), 50);
    const t = pos / SR, tr = m.truth[Math.floor((t - 0.05) * 20)] || 0;
    if (t < 14) continue;
    if (tr) { sung++; if (res.voiced) { hit++; if (Math.abs(P.diff(res.midi + res.tune / 100, tr)) < 0.6) right++; } }
    else if (!m.any[Math.floor((t - 0.05) * 20)] && !m.any[Math.floor((t - 0.2) * 20)]) { quiet++; if (res.voiced) falseV++; }
    if (res.voiced) { voiced++; if (res.ok) ok++; }
  }
  const sc = e.scale(), wantSet = [0, 2, 4, 5, 7, 9, 11].map(function (d) { return (d + m.key) % 12; });
  const keyOk = sc && wantSet.every(function (pc) { return sc[pc]; });
  const okRate = voiced ? ok / voiced : 0, hitRate = sung ? hit / sung : 0, rightRate = hit ? right / hit : 0;
  const line = name + ': 音階 ' + (keyOk ? '○' : '× rot=' + e.keyRot) + ' / チューニング ' + e.tune().toFixed(0) + ' / 声を ひろう ' + (hitRate * 100).toFixed(0) + '% / 高さが 正しい ' + (rightRate * 100).toFixed(0) + '% / 合ってる ' + (okRate * 100).toFixed(0) + '% / 歌って ないのに 声 ' + (quiet ? (falseV / quiet * 100).toFixed(0) : '-') + '%';
  const bad = [];
  if (want.key && !keyOk) bad.push('音階');
  if (want.okMin != null && okRate < want.okMin) bad.push('合ってる が 低い');
  if (want.okMax != null && okRate > want.okMax) bad.push('合ってる が 高い');
  if (want.hitMin != null && hitRate < want.hitMin) bad.push('声を ひろえない');
  if (want.tune != null && Math.abs(e.tune() - want.tune) > 8) bad.push('チューニング');
  if (want.falseMax != null && quiet && falseV / quiet > want.falseMax) bad.push('歌って ないのに 声');
  if (want.rightMin != null && rightRate < want.rightMin) bad.push('高さ');
  if (bad.length) { fails++; console.log('FAIL ' + line + ' ← ' + bad.join('・')); }
  else if (VERB) console.log('ok   ' + line);
}
// 正しく 歌う（キーを かえて）
[0, 2, 5, 7, 10].forEach(function (k) { run('正しく key=' + k, { key: k }, { key: true, okMin: 0.75, hitMin: 0.8, falseMax: 0.1, rightMin: 0.85 }); });
// 半音 ずれた キーで 歌う（音痴に 多い）→ 低い
run('半音 上で', { key: 0, userShift: 1 }, { key: true, okMax: 0.45, hitMin: 0.8 });
run('半音 下で', { key: 5, userShift: -1 }, { key: true, okMax: 0.45, hitMin: 0.8 });
run('全音 上で（弱点：音階の 5つが 同じ）', { key: 0, userShift: 2 }, { key: true, okMax: 0.85 });
// 音と 音の あいだ（40〜50 セント ずれ）→ 低い
run('45セント 低い', { key: 0, userCents: -45 }, { key: true, okMax: 0.5 });
run('50セント 高い', { key: 7, userCents: 50 }, { key: true, okMax: 0.5 });
// でたらめ
run('でたらめ', { key: 0, random: true }, { key: true, okMax: 0.7 });
// 曲の チューニングが ずれて いる（+25 セント）→ ずれを 見つけて、正しく 歌えば 合う
run('曲が +25セント', { key: 0, tune: 25 }, { key: true, okMin: 0.75, tune: 25 });
// 小さい 声（曲と 同じ くらい）でも ひろう
run('小さい 声（曲と 同じ くらい＝ひろいにくい）', { key: 0, userGain: 0.1 }, { key: true });
run('曲が 大きめ（声は 曲の 2倍）', { key: 0, userGain: 0.22 }, { key: true, okMin: 0.75, falseMax: 0.1 });
run('曲が 大きめで 半音 上', { key: 0, userGain: 0.22, userShift: 1 }, { key: true, okMax: 0.45 });
// 歌わない（曲だけ）→ 声と まちがえない
run('曲だけ', { key: 0, userGain: 0 }, { key: true, falseMax: 0.05 });
// 曲なし（声だけ）→ 音階は きめず、音と 音の あいだだけ 見る
run('声だけ 正しく', { key: 0, noMusic: true }, { okMin: 0.8, hitMin: 0.8 });
console.log(fails ? fails + ' failure(s)' : 'ALL OK');
process.exit(fails ? 1 : 0);
