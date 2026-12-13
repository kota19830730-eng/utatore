/* うたトレ：曲を1回聞かせて、メロディ（ガイドバー）を作る計算（ブラウザでも node でも動く）。
   マイクには伴奏もまざって入る。1コマごとに「倍音がそろっている高さ」の候補を出し（倍音の足し算）、
   あとで全部のコマをつないで いちばん自然な道を選び（急に とばない・弱い所は休み）、半音ごとのバーにまとめる。
   オクターブの読みちがいは残ることがある → 判定はオクターブちがいを同じ音とみなす（songui.js）。
   使い方: const L = new UTMelody.Learner(sr); L.push(buf8192, 秒); const g = L.build();
   g = { notes: [{ t0, t1, m }], tune（セント）, cov（バーのある時間のわりあい）, dur（聞いた秒） } */
(function (root) {
  'use strict';
  const node = typeof module !== 'undefined' && module.exports;
  const SG = node ? require('./song.js') : root.UTSong;
  const N = SG.N;
  const LO = 48, HI = 84, RES = 10;            // ド3〜ド6・10 セントきざみ
  const BINS = (HI - LO) * RES + 1;
  const K = 4;
  // 道えらびの重みと、バーのまとめ方（P は検査から変えられる）
  const P = { UNVOICED: 0.45, JUMP: 0.05, ONOFF: 0.18, MIN_NOTE: 0.14, GAP: 0.12, SHORT: 0.3, JOIN: 0.3, LONE: 0.5, LONE_GAP: 1.0, FOLD: 9, SIMPLE: 1, HARM: 6, DECAY: 0.8 };

  function Learner(sr) {
    this.sr = sr;
    this.re = new Float32Array(N); this.im = new Float32Array(N); this.mag = new Float32Array(N / 2);
    this.sal = new Float32Array(BINS);
    this.frames = [];        // { t, c: [[midi, 強さ], …] }
    this.peak = 0;           // これまでの いちばん強い候補（その場の表示用）
  }
  // 1コマ：候補を出してためる。返すもの＝その場で見せる高さ（弱いときは null）
  Learner.prototype.push = function (buf, tSec) {
    const sr = this.sr, mag = this.mag, sal = this.sal, binHz = sr / N;
    SG.fft(buf, this.re, this.im, mag);
    const lo = Math.floor(110 / binHz), hi = Math.min(N / 2 - 2, Math.ceil(4200 / binHz));
    let top = 0;
    for (let i = lo; i <= hi; i++) if (mag[i] > top) top = mag[i];
    sal.fill(0);
    const frame = { t: tSec - N / 2 / sr, c: [] };   // 窓のまん中の時こく
    if (top > 0.5) {
      for (let i = lo + 1; i < hi; i++) {
        const m = mag[i];
        if (m < top * 0.03 || m <= mag[i - 1] || m < mag[i + 1]) continue;
        const a = Math.log(mag[i - 1] + 1e-9), b = Math.log(m), d = Math.log(mag[i + 1] + 1e-9);
        const den = a - 2 * b + d;
        const f = (i + (den ? 0.5 * (a - d) / den : 0)) * binHz;
        const w = Math.sqrt(m);
        let g = 1;
        for (let h = 1; h <= P.HARM; h++, g *= P.DECAY) {
          const midi = 69 + 12 * Math.log2(f / h / 440);
          if (midi < LO) break;
          if (midi > HI) continue;
          const x = (midi - LO) * RES, k = Math.round(x), v = w * g;
          sal[k] += v;
          if (k > 0) sal[k - 1] += v * 0.7; if (k < BINS - 1) sal[k + 1] += v * 0.7;
          if (k > 1) sal[k - 2] += v * 0.3; if (k < BINS - 2) sal[k + 2] += v * 0.3;
        }
      }
      // 山を K 個
      for (let n = 0; n < K; n++) {
        let bi = -1, bv = 0;
        for (let i = 1; i < BINS - 1; i++) if (sal[i] > bv && sal[i] >= sal[i - 1] && sal[i] >= sal[i + 1]) { bv = sal[i]; bi = i; }
        if (bi < 0) break;
        const l = sal[bi - 1], r = sal[bi + 1], dn = l - 2 * bv + r;
        frame.c.push([LO + (bi + (dn ? 0.5 * (l - r) / dn : 0)) / RES, bv]);
        for (let i = Math.max(0, bi - 8); i <= Math.min(BINS - 1, bi + 8); i++) sal[i] = 0;   // まわり ±80 セントを消して次の山へ
      }
    }
    this.frames.push(frame);
    if (!frame.c.length) return null;
    if (frame.c[0][1] > this.peak) this.peak = frame.c[0][1];
    return frame.c[0][1] > this.peak * 0.35 ? frame.c[0][0] : null;
  };

  // 全部のコマから、いちばん自然な道（高さ or 休み）を選ぶ
  function track(frames) {
    const n = frames.length;
    if (!n) return [];
    const tops = [];
    for (let i = 0; i < n; i++) if (frames[i].c.length) tops.push(frames[i].c[0][1]);
    if (!tops.length) return new Array(n).fill(null);
    tops.sort(function (a, b) { return a - b; });
    const ref = tops[Math.floor(tops.length * 0.9)] || 1;
    const cost = [], back = [];
    for (let i = 0; i < n; i++) {
      const c = frames[i].c, row = new Float64Array(c.length + 1), bk = new Int8Array(c.length + 1);
      for (let j = 0; j <= c.length; j++) {
        const emit = j === c.length ? P.UNVOICED : 1 - Math.min(1, c[j][1] / ref);
        if (i === 0) { row[j] = emit; bk[j] = -1; continue; }
        const pc = frames[i - 1].c, prev = cost[i - 1];
        let best = Infinity, bj = 0;
        for (let p = 0; p <= pc.length; p++) {
          let tr;
          if (p === pc.length && j === c.length) tr = 0;
          else if (p === pc.length || j === c.length) tr = P.ONOFF;
          else tr = P.JUMP * Math.min(12, Math.abs(c[j][0] - pc[p][0]));
          const v = prev[p] + tr;
          if (v < best) { best = v; bj = p; }
        }
        row[j] = best + emit; bk[j] = bj;
      }
      cost.push(row); back.push(bk);
    }
    const path = new Array(n);
    let j = 0, bestV = Infinity;
    for (let k = 0; k < cost[n - 1].length; k++) if (cost[n - 1][k] < bestV) { bestV = cost[n - 1][k]; j = k; }
    for (let i = n - 1; i >= 0; i--) { path[i] = j === frames[i].c.length ? null : frames[i].c[j][0]; j = back[i][j]; }
    return path;
  }

  // 歌いやすい形にまとめる：オクターブの とびをたたむ → 細切れを となりへ → 同じ音をつなぐ → ぽつんと はなれた短いバーをすてる
  function len(x) { return x.t1 - x.t0; }
  function joinSame(a, gap) {
    const out = [];
    a.forEach(function (x) { const l = out[out.length - 1]; if (l && l.m === x.m && x.t0 - l.t1 <= gap) l.t1 = Math.max(l.t1, x.t1); else out.push(x); });
    return out;
  }
  function simplify(notes) {
    if (!notes.length) return notes;
    // 1) オクターブをたたむ（判定はオクターブを問わないので、絵だけ なめらかに）。
    //    すぐ前のバーから FOLD 半音より大きく とぶときだけ、前のバーに近いオクターブへ。全体のまん中から 14 半音より はなれない
    const ws = [];
    notes.forEach(function (x) { for (let k = Math.max(1, Math.round(len(x) / 0.05)); k > 0; k--) ws.push(x.m); });
    ws.sort(function (a, b) { return a - b; });
    const mid = ws[Math.floor(ws.length / 2)];
    let prev = null;
    notes.forEach(function (x) {
      if (prev && x.t0 - prev.t1 < 1 && Math.abs(x.m - prev.m) > P.FOLD) x.m += 12 * Math.round((prev.m - x.m) / 12);
      while (x.m - mid > 14) x.m -= 12;
      while (mid - x.m > 14) x.m += 12;
      prev = x;
    });
    let a = joinSame(notes, P.GAP);
    // 2) 細切れ（SHORT より短い）を、短い順に となりへ まとめる。となりが 2 半音より遠い／はなれている ときは すてる
    for (;;) {
      let bi = -1, bl = P.SHORT;
      for (let i = 0; i < a.length; i++) if (len(a[i]) < bl) { bl = len(a[i]); bi = i; }
      if (bi < 0) break;
      const x = a[bi], L = a[bi - 1], R = a[bi + 1];
      const okL = L && x.t0 - L.t1 <= P.GAP && Math.abs(L.m - x.m) <= 2, okR = R && R.t0 - x.t1 <= P.GAP && Math.abs(R.m - x.m) <= 2;
      if (okL && (!okR || len(L) >= len(R))) L.t1 = x.t1;
      else if (okR) R.t0 = x.t0;
      a.splice(bi, 1);
      a = joinSame(a, P.GAP);
    }
    // 3) 同じ音は 少しの すきまなら 1本に
    a = joinSame(a, P.JOIN);
    // 4) ぽつんと はなれた短いバー（伴奏を拾ったもの が多い）
    return a.filter(function (x, i) {
      if (len(x) >= P.LONE) return true;
      const L = a[i - 1], R = a[i + 1];
      return (L && x.t0 - L.t1 <= P.LONE_GAP) || (R && R.t0 - x.t1 <= P.LONE_GAP);
    });
  }

  Learner.prototype.build = function () {
    const GAP = P.GAP, MIN_NOTE = P.MIN_NOTE;
    const fr = this.frames, n = fr.length;
    const empty = { notes: [], tune: 0, cov: 0, dur: 0 };
    if (n < 10) return empty;
    const path = track(fr);
    // チューニングのずれ（半音からの はみ出しの 円の平均）
    let sr = 0, si = 0, cnt = 0;
    for (let i = 0; i < n; i++) if (path[i] != null) { const d = path[i] - Math.round(path[i]); sr += Math.cos(2 * Math.PI * d); si += Math.sin(2 * Math.PI * d); cnt++; }
    if (!cnt) return empty;
    const tune = Math.sqrt(sr * sr + si * si) / cnt > 0.25 ? Math.atan2(si, sr) / (2 * Math.PI) : 0;
    // ならす（5コマの中央値）
    const sm = new Array(n);
    for (let i = 0; i < n; i++) {
      if (path[i] == null) { sm[i] = null; continue; }
      const w = [];
      for (let k = -2; k <= 2; k++) { const v = path[i + k]; if (v != null && Math.abs(v - path[i]) < 2.5) w.push(v); }
      w.sort(function (a, b) { return a - b; });
      sm[i] = w[Math.floor(w.length / 2)] - tune;
    }
    // 半音のバーにまとめる（±0.7 半音までは同じバーのまま＝ビブラートで切らない）
    const raw = [];
    let cur = null;
    for (let i = 0; i < n; i++) {
      const v = sm[i], t = fr[i].t;
      if (v == null) { if (cur && t - cur.t1 > GAP) { raw.push(cur); cur = null; } continue; }
      if (cur && Math.abs(v - cur.m) <= 0.7 && t - cur.t1 <= GAP) { cur.t1 = t; continue; }
      if (cur) raw.push(cur);
      cur = { t0: t, t1: t, m: Math.round(v) };
    }
    if (cur) raw.push(cur);
    // コマの長さぶん のばす・短いものをすてる・となりの同じ音をつなぐ
    const step = n > 1 ? (fr[n - 1].t - fr[0].t) / (n - 1) : 0.04;
    const notes = [];
    raw.forEach(function (r) {
      r.t1 += step;
      const last = notes[notes.length - 1];
      if (last && last.m === r.m && r.t0 - last.t1 <= GAP) { last.t1 = r.t1; return; }
      notes.push(r);
    });
    let kept = notes.filter(function (x) { return x.t1 - x.t0 >= MIN_NOTE; });
    if (P.SIMPLE) kept = simplify(kept);
    let sum = 0;
    kept.forEach(function (x) { x.t0 = Math.max(0, x.t0); sum += x.t1 - x.t0; });
    const dur = Math.max(0.001, fr[n - 1].t - fr[0].t);
    return { notes: kept, tune: tune * 100, cov: Math.min(1, sum / dur), dur: dur };
  };

  // 保存用：整数のならびに（[はじまり 1/100 秒, 長さ 1/100 秒, 音の番号, …]）
  function pack(g) { const a = []; g.notes.forEach(function (x) { a.push(Math.round(x.t0 * 100), Math.max(1, Math.round((x.t1 - x.t0) * 100)), x.m); }); return a; }
  function unpack(a) { const out = []; for (let i = 0; i + 2 < a.length; i += 3) out.push({ t0: a[i] / 100, t1: (a[i] + a[i + 1]) / 100, m: a[i + 2] }); return out; }
  // 声とガイドのちがい（半音・オクターブちがいは同じ音）。−6〜6
  function diff(voice, m) { let d = (voice - m) % 12; if (d > 6) d -= 12; if (d < -6) d += 12; return d; }
  // その時こくのバー（少しの早い/おそいは許す）。notes は時間の順
  function at(notes, t, tol) {
    let lo = 0, hi = notes.length - 1, best = null;
    while (lo <= hi) { const mid = (lo + hi) >> 1; if (notes[mid].t1 < t - tol) lo = mid + 1; else { best = mid; hi = mid - 1; } }
    const out = [];
    for (let i = best == null ? notes.length : best; i < notes.length && notes[i].t0 <= t + tol; i++) out.push(notes[i]);
    return out;
  }

  const api = { P: P, VER: 2, simplify: simplify, Learner: Learner, pack: pack, unpack: unpack, diff: diff, at: at };
  if (node) module.exports = api; else root.UTMelody = api;
})(typeof self !== 'undefined' ? self : this);
