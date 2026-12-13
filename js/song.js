/* うたトレ：曲に 合わせて 歌う ときの 計算（ブラウザでも node でも 動く）。
   マイクには「スピーカーの 曲」と「口の 近くの 声」が まざって 入る。正解の 楽譜は ない ので、
     ① 声の 高さ（まざった 音の 中で いちばん 強い 声＝YIN）
     ② 曲の 音（声の 倍音を のぞいた スペクトルの 山）→ 12音の 強さ（クロマ）→ 曲の 音階（7つの 音）と チューニング
   を その場で 出し、「声が 曲の 音階の 音に 乗って いるか（±35 セント）」を 判定する。
   使い方: const e = new UTSong.Engine(sampleRate); const r = e.push(buf8192, dtMs);
   r = { voiced, midi, cents, inScale, ok, keyKnown, scale:[12], tune, level } */
(function (root) {
  'use strict';
  const P = (typeof module !== 'undefined' && module.exports) ? require('./pitch.js') : root.UTPitch;
  const N = 8192;
  const OK_CENTS = 35;
  const KEY_AFTER_S = 8;       // 曲を これだけ 聞いたら 音階を きめる
  const KMAJ = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
  const KMIN = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
  const MAJ_SET = [1, 0, 1, 0, 1, 1, 0, 1, 0, 1, 0, 1];

  // ---- FFT（2の べき乗・その場で）----
  const hann = new Float32Array(N);
  for (let i = 0; i < N; i++) hann[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (N - 1));
  const rev = new Uint16Array(N);
  (function () { const bits = Math.log2(N); for (let i = 0; i < N; i++) { let r = 0; for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b); rev[i] = r; } })();
  const cosT = new Float32Array(N / 2), sinT = new Float32Array(N / 2);
  for (let i = 0; i < N / 2; i++) { cosT[i] = Math.cos(2 * Math.PI * i / N); sinT[i] = Math.sin(2 * Math.PI * i / N); }
  function fftMag(buf, re, im, mag) {
    for (let i = 0; i < N; i++) { re[rev[i]] = buf[i] * hann[i]; im[rev[i]] = 0; }
    for (let size = 2; size <= N; size <<= 1) {
      const half = size >> 1, step = N / size;
      for (let s = 0; s < N; s += size) {
        for (let k = 0, t = 0; k < half; k++, t += step) {
          const a = s + k, b = a + half;
          const xr = re[b] * cosT[t] + im[b] * sinT[t], xi = im[b] * cosT[t] - re[b] * sinT[t];
          re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
        }
      }
    }
    for (let i = 0; i < N / 2; i++) mag[i] = Math.sqrt(re[i] * re[i] + im[i] * im[i]);
  }

  function corr(a, b, rot) {
    let ma = 0, mb = 0;
    for (let i = 0; i < 12; i++) { ma += a[i]; mb += b[i]; }
    ma /= 12; mb /= 12;
    let s = 0, sa = 0, sb = 0;
    for (let i = 0; i < 12; i++) { const x = a[i] - ma, y = b[(i - rot + 12) % 12] - mb; s += x * y; sa += x * x; sb += y * y; }
    return sa > 0 && sb > 0 ? s / Math.sqrt(sa * sb) : 0;
  }

  function Engine(sr) {
    this.sr = sr;
    this.re = new Float32Array(N); this.im = new Float32Array(N); this.mag = new Float32Array(N / 2);
    this.chroma = new Float32Array(12);   // 長い 時間の 12音の 強さ（音階を きめる）
    this.tuneRe = 0; this.tuneIm = 0; this.tuneW = 0;
    this.musicS = 0;
    this.keyRot = -1;                     // 音階（長調の 主音の 番号。短調は 同じ 音の 長調に まとめる）
    this.levels = [];                     // さいきんの 音の 大きさ（曲だけの 大きさを 知る）
    this.recent = [];
    this.tail = new Float32Array(2048);
  }
  Engine.prototype.tune = function () {
    // 曲の チューニングの ずれ（セント）。山が そろって いる ときだけ 信じる
    if (this.tuneW <= 0) return 0;
    const m = Math.sqrt(this.tuneRe * this.tuneRe + this.tuneIm * this.tuneIm) / this.tuneW;
    return m > 0.25 ? Math.atan2(this.tuneIm, this.tuneRe) / (2 * Math.PI) * 100 : 0;
  };
  Engine.prototype.scale = function () {
    if (this.keyRot < 0) return null;
    const out = [];
    for (let i = 0; i < 12; i++) out.push(MAJ_SET[(i - this.keyRot + 12) % 12]);
    return out;
  };
  Engine.prototype.push = function (buf, dtMs) {
    const sr = this.sr, dt = Math.max(0.001, (dtMs || 50) / 1000);
    // --- 音の 大きさ と「曲だけ の 大きさ」---
    let sum = 0;
    for (let i = N - 2048; i < N; i++) sum += buf[i] * buf[i];
    const rms = Math.sqrt(sum / 2048);
    this.levels.push(rms);
    if (this.levels.length > 300) this.levels.shift();
    let floor = 0;
    if (this.levels.length >= 40) { const s = this.levels.slice().sort(function (a, b) { return a - b; }); floor = s[Math.floor(s.length * 0.1)]; }   // 下から 1わり＝曲だけの ときの 大きさ
    // --- 声の 高さ ---
    for (let i = 0; i < 2048; i++) this.tail[i] = buf[N - 2048 + i];
    const y = P.detect(this.tail, sr, { loose: true });
    // 口の 近くの 声は 曲より ずっと 大きい → 曲だけの 大きさの 2倍（6dB）を こえた ときだけ 声と みなす（曲の 歌手を ひろわない）
    const loud = rms > Math.max(0.012, floor * 2);
    let f0 = 0;
    if (y && loud && y.clarity >= 0.62) f0 = y.hz;
    // --- 曲の 音：声の 倍音を のぞいた 山 ---
    fftMag(buf, this.re, this.im, this.mag);
    const mag = this.mag, binHz = sr / N;
    const lo = Math.floor(130 / binHz), hi = Math.ceil(1400 / binHz);
    let top = 0;
    for (let i = lo; i <= hi; i++) if (mag[i] > top) top = mag[i];
    const c = new Float32Array(12);
    let total = 0, tr = 0, ti = 0, tw = 0;
    const tune = this.tune();
    if (top > 0.5) {   // 無音では ない（Hann 8192 の 山の 高さで 0.5 ≒ とても 小さい 音）
      for (let i = lo + 1; i < hi; i++) {
        const m = mag[i];
        if (m < top * 0.04 || m <= mag[i - 1] || m < mag[i + 1]) continue;
        // 山の 位置を 細かく（対数の 放物線）
        const a = Math.log(mag[i - 1] + 1e-9), b = Math.log(m), d = Math.log(mag[i + 1] + 1e-9);
        const den = a - 2 * b + d;
        const f = (i + (den ? 0.5 * (a - d) / den : 0)) * binHz;
        if (f0) {
          const k = Math.max(1, Math.round(f / f0));
          if (Math.abs(1200 * Math.log2(f / (k * f0))) < 70) continue;   // 声の 倍音
        }
        const midi = P.toMidi(f), w = Math.sqrt(m);
        const dev = midi - Math.round(midi);                     // −0.5〜0.5（チューニング 用）
        tr += w * Math.cos(2 * Math.PI * dev); ti += w * Math.sin(2 * Math.PI * dev); tw += w;
        const pc = ((Math.round(midi - tune / 100) % 12) + 12) % 12;
        c[pc] += w; total += w;
      }
    }
    if (total > 0) {
      const a = Math.min(1, dt / 25);
      for (let i = 0; i < 12; i++) this.chroma[i] += (c[i] / total - this.chroma[i]) * a;
      const at = Math.min(1, dt / 40);
      this.tuneRe += (tr - this.tuneRe) * at; this.tuneIm += (ti - this.tuneIm) * at; this.tuneW += (tw - this.tuneW) * at;
      this.musicS += dt;
    }
    // --- 音階：12 とおりの 長調／短調と くらべる（ふらふら しない ように、はっきり 上回った ときだけ かえる）---
    if (this.musicS >= KEY_AFTER_S) {
      let best = -1, bestS = -2;
      const sc = [];
      for (let r = 0; r < 12; r++) {
        const s = Math.max(corr(this.chroma, KMAJ, r), corr(this.chroma, KMIN, (r + 9) % 12));
        sc.push(s);
        if (s > bestS) { bestS = s; best = r; }
      }
      if (this.keyRot < 0 || (best !== this.keyRot && bestS > sc[this.keyRot] + 0.06)) this.keyRot = best;
    }
    // --- 判定 ---
    const out = { voiced: false, midi: null, cents: 0, inScale: true, ok: false, keyKnown: this.keyRot >= 0, tune: tune, level: rms, floor: floor };
    if (!f0) { this.recent = []; return out; }
    this.recent.push(P.toMidi(f0));
    if (this.recent.length > 3) this.recent.shift();
    const m = P.median(this.recent) - tune / 100;
    const near = Math.round(m);
    out.voiced = true; out.midi = m; out.cents = (m - near) * 100;
    if (this.keyRot >= 0) out.inScale = !!MAJ_SET[(((near - this.keyRot) % 12) + 12) % 12];
    out.ok = Math.abs(out.cents) <= OK_CENTS && out.inScale;
    return out;
  };

  const NAMES = ['ド', 'ド♯', 'レ', 'レ♯', 'ミ', 'ファ', 'ファ♯', 'ソ', 'ソ♯', 'ラ', 'ラ♯', 'シ'];
  const api = { Engine: Engine, N: N, OK_CENTS: OK_CENTS, NAMES: NAMES, fft: fftMag };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.UTSong = api;
})(typeof self !== 'undefined' ? self : this);
