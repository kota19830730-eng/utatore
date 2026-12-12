/* うたトレ：声の 高さを はかる（YIN 方式）。ブラウザでも node でも 動く。
   detect(buf, sampleRate) → { hz, clarity, rms } か null（声が ない・はっきり しない）
   - 声の はんい 70〜1000 Hz（男の人の 低い 声〜子どもの 高い 声）
   - buf は 2048 点 いじょう（48kHz で 70Hz の 2しゅうき ぶん） */
(function (root) {
  'use strict';
  const MIN_HZ = 70, MAX_HZ = 1000, THRESH = 0.15, RMS_MIN = 0.008;

  function detect(buf, sr, opts) {
    const N = buf.length;
    let sum = 0;
    for (let i = 0; i < N; i++) sum += buf[i] * buf[i];
    const rms = Math.sqrt(sum / N);
    if (rms < RMS_MIN) return null;
    const maxTau = Math.min(Math.floor(sr / MIN_HZ), Math.floor(N / 2));
    const minTau = Math.max(2, Math.floor(sr / MAX_HZ));
    const W = N - maxTau;
    const d = new Float32Array(maxTau + 1);
    for (let tau = 1; tau <= maxTau; tau++) {
      let s = 0;
      for (let i = 0; i < W; i++) { const x = buf[i] - buf[i + tau]; s += x * x; }
      d[tau] = s;
    }
    // 累積平均で 正規化（YIN の 2だんめ）
    let run = 0;
    d[0] = 1;
    for (let tau = 1; tau <= maxTau; tau++) { run += d[tau]; d[tau] = run > 0 ? d[tau] * tau / run : 1; }
    // しきい値を 下回る さいしょの 谷
    let tau = -1;
    for (let t = minTau; t <= maxTau; t++) {
      if (d[t] < THRESH) {
        while (t + 1 <= maxTau && d[t + 1] < d[t]) t++;
        tau = t;
        break;
      }
    }
    // 曲と まざった 声（opts.loose）：しきい値に とどかなくても、いちばん 深い 谷と ほぼ 同じ 深さの さいしょの 谷を とる
    if (tau < 0 && opts && opts.loose) {
      let gm = 1;
      for (let t = minTau; t <= maxTau; t++) if (d[t] < gm) gm = d[t];
      if (gm < 0.42) {
        for (let t = minTau + 1; t < maxTau; t++) {
          if (d[t] <= gm + 0.05 && d[t] <= d[t - 1] && d[t] <= d[t + 1]) { tau = t; break; }
        }
      }
    }
    if (tau < 0) return null;
    // 放物線で 細かく
    let better = tau;
    if (tau > 1 && tau < maxTau) {
      const a = d[tau - 1], b = d[tau], c = d[tau + 1];
      const den = a - 2 * b + c;
      if (den !== 0) better = tau + (a - c) / (2 * den);
    }
    const hz = sr / better;
    if (hz < MIN_HZ || hz > MAX_HZ) return null;
    return { hz: hz, clarity: 1 - d[tau], rms: rms };
  }

  // 音の 高さ ←→ 番号（69 = ラ 440Hz・1 = 半音）
  function toMidi(hz) { return 69 + 12 * Math.log(hz / 440) / Math.LN2; }
  function toHz(midi) { return 440 * Math.pow(2, (midi - 69) / 12); }
  // 目標との ちがい（半音）。オクターブ ちがいは 同じ 音と みなす（−6〜+6）
  function diff(midi, target) { return ((((midi - target + 6) % 12) + 12) % 12) - 6; }
  function median(a) { const b = a.slice().sort(function (x, y) { return x - y; }); const m = b.length >> 1; return b.length ? (b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2) : NaN; }

  const api = { detect: detect, toMidi: toMidi, toHz: toHz, diff: diff, median: median };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.UTPitch = api;
})(typeof self !== 'undefined' ? self : this);
