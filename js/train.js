/* うたトレ：安定感（のばす声のゆれ）とリズム（タップのずれ）の計算。画面なし・node でも動く。
   steady(pts)  pts = [{t: ミリ秒, c: セント（まん中からのずれ）または null}]
                → { ms, n, wobble（ゆれ＝かたむきを除いた標準偏差・セント）, drift（のばす間に上がった/下がった量・セント） }
   rhythm(n, taps, iv)  taps = [{k: 何拍め（0〜n-1）, off: ミリ秒（−＝早い）}]
                → { n, hit, miss, mean, sd, good（±GOOD_MS 以内の数）, offs[] } */
(function (root) {
  'use strict';
  const GOOD_MS = 60;

  function steady(pts) {
    const p = pts.filter(function (q) { return q.c != null; });
    const n = p.length;
    if (n < 5) return { ms: 0, n: n, wobble: null, drift: 0 };
    let st = 0, sc = 0;
    p.forEach(function (q) { st += q.t; sc += q.c; });
    const mt = st / n, mc = sc / n;
    let num = 0, den = 0;
    p.forEach(function (q) { num += (q.t - mt) * (q.c - mc); den += (q.t - mt) * (q.t - mt); });
    const slope = den ? num / den : 0;
    let ss = 0;
    p.forEach(function (q) { const r = q.c - (mc + slope * (q.t - mt)); ss += r * r; });
    const ms = p[n - 1].t - p[0].t;
    return { ms: ms, n: n, wobble: Math.sqrt(ss / n), drift: slope * ms };
  }

  function rhythm(n, taps, iv) {
    const best = {};
    taps.forEach(function (t) {
      if (t.k < 0 || t.k >= n || Math.abs(t.off) > iv / 2) return;
      if (!(t.k in best) || Math.abs(t.off) < Math.abs(best[t.k])) best[t.k] = t.off;   // 1拍に 2回 たたいたら 近い ほう
    });
    const offs = Object.keys(best).map(function (k) { return best[k]; });
    const hit = offs.length;
    if (!hit) return { n: n, hit: 0, miss: n, mean: 0, sd: null, good: 0, offs: [] };
    const mean = offs.reduce(function (a, b) { return a + b; }, 0) / hit;
    const sd = Math.sqrt(offs.reduce(function (a, b) { return a + (b - mean) * (b - mean); }, 0) / hit);
    const good = offs.filter(function (o) { return Math.abs(o) <= GOOD_MS; }).length;
    return { n: n, hit: hit, miss: n - hit, mean: mean, sd: sd, good: good, offs: offs };
  }

  const api = { steady: steady, rhythm: rhythm, GOOD_MS: GOOD_MS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.UTTrain = api;
})(typeof window !== 'undefined' ? window : globalThis);
