/* うたトレ：AI（RMVPE）でガイドバーを作るための 表がわ。
   ・入れる：モデル（186MB）を 16MB ずつ取ってきて端末（Cache Storage）にしまう。とちゅうで切れても、しまえた所の続きから。
     動かす部品（vendor/ort）も同じ所にしまう（オフラインでも動くように。sw.js は caches.match で全部の箱を見る）。
   ・Session：聞かせる回のマイクの音を、動画の時間といっしょに受けとり、10 秒ずつ Worker（ai-worker.js）で計算する。
     結果＝10ms ごとの { t（動画の秒）, m（MIDI か null）}。バーにするのは melody.js の fromF0。
   ネットにつなぐのは「入れる」ときだけ（Hugging Face）。声や曲はどこにも送らない。 */
(function (root) {
  'use strict';
  const MODEL_URL = 'https://huggingface.co/Scicom-intl/rmvpe-onnx/resolve/df25b8a1296f183d0bd8ddabeb616f0dcbf26d54/rmvpe.onnx';
  const MODEL_SIZE = 185845903;
  const PART = 16 * 1024 * 1024;
  const NPARTS = Math.ceil(MODEL_SIZE / PART);
  const CACHE = 'utatore-ai-v1';            // sw.js の activate で消さない箱
  const KEY = 'utatore-ai';
  const VENDOR = ['vendor/ort/ort.wasm.min.js', 'vendor/ort/ort-wasm-simd-threaded.mjs', 'vendor/ort/ort-wasm-simd-threaded.wasm'];
  // js/ai-worker.js はアプリ本体の箱（sw.js の FILES）に入れる。こちらに入れると、直したあとも古いものが先に見つかる
  const CH = 10, PAD = 1;                   // 10 秒ずつ・前後 1 秒は のりしろ（はしの計算がくるわないように）

  // アプリの いちばん上（js/ の一つ上）を基準にする（tools/ の検査ページから読んでも同じ所を見る）
  const BASE = new URL('..', (document.currentScript && document.currentScript.src) || location.href).href;
  function abs(u) { return new URL(u, BASE).href; }
  function partUrl(i) { return abs('ai/rmvpe-' + i + '.bin'); }
  function info() { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } }
  function setInfo(o) { try { localStorage.setItem(KEY, JSON.stringify(o)); } catch (e) {} }
  const supported = !!(root.caches && root.Worker && root.WebAssembly && root.fetch);

  // 'none'（入れていない）／'partial'（とちゅうまで）／'ready'
  function status() {
    if (!supported) return 'none';
    const i = info();
    return i.ready ? 'ready' : i.got ? 'partial' : 'none';
  }
  function percent() { const i = info(); return i.ready ? 100 : Math.round((i.got || 0) / NPARTS * 100); }

  // しまった物が本当に残っているか（端末の空きが少ないと消されることがある）
  async function verify() {
    if (!supported) return false;
    const c = await caches.open(CACHE);
    for (let i = 0; i < NPARTS; i++) if (!(await c.match(partUrl(i)))) { const o = info(); o.ready = false; o.got = Math.min(o.got || 0, i); setInfo(o); return false; }
    for (const v of VENDOR) if (!(await c.match(abs(v)))) { const o = info(); o.ready = false; setInfo(o); return false; }
    return true;
  }

  let dl = null;
  // 入れる。onProg(0〜1)。とちゅうで切れたら、3 回まで少し待って取り直す。それでもだめなら reject（続きは次に押したとき）
  function download(onProg) {
    if (dl) return dl;
    dl = (async function () {
      try { if (navigator.storage && navigator.storage.persist) await navigator.storage.persist(); } catch (e) {}
      const c = await caches.open(CACHE);
      let got = 0;
      for (let i = 0; i < NPARTS; i++) if (await c.match(partUrl(i))) got++;
      const report = function (extra) { if (onProg) onProg(Math.min(1, (got * PART + (extra || 0)) / MODEL_SIZE)); };
      report(0);
      for (let i = 0; i < NPARTS; i++) {
        if (await c.match(partUrl(i))) continue;
        const a = i * PART, b = Math.min(MODEL_SIZE, a + PART) - 1;
        let tries = 0;
        for (;;) {
          try {
            const res = await fetch(MODEL_URL, { headers: { Range: 'bytes=' + a + '-' + b }, cache: 'no-store' });
            if (res.status !== 206 && !(res.status === 200 && a === 0 && b === MODEL_SIZE - 1)) throw new Error('HTTP ' + res.status);
            const reader = res.body.getReader(), chunks = [];
            let n = 0;
            for (;;) { const r = await reader.read(); if (r.done) break; chunks.push(r.value); n += r.value.length; report(n); }
            if (n !== b - a + 1) throw new Error('short ' + n);
            const u8 = new Uint8Array(n); let o = 0;
            chunks.forEach(function (x) { u8.set(x, o); o += x.length; });
            await c.put(partUrl(i), new Response(u8, { headers: { 'Content-Type': 'application/octet-stream' } }));
            break;
          } catch (e) {
            if (++tries >= 3) throw e;
            await new Promise(function (r) { setTimeout(r, 1500 * tries); });
          }
        }
        got++;
        const o = info(); o.got = got; setInfo(o);
        report(0);
      }
      for (const v of VENDOR) {
        if (await c.match(abs(v))) continue;
        const res = await fetch(abs(v), { cache: 'reload' });
        if (!res.ok) throw new Error('HTTP ' + res.status + ' ' + v);
        await c.put(abs(v), res);
      }
      const o = info(); o.got = NPARTS; o.ready = true; o.at = Date.now(); setInfo(o);
      if (onProg) onProg(1);
      return true;
    })();
    dl.then(function () { dl = null; }, function () { dl = null; });
    return dl;
  }

  /* ---------- Worker は 1 つだけ作って使い回す ---------- */
  let worker = null, wReady = null, seq = 0;
  const waits = {};
  function getWorker() {
    if (wReady) return wReady;
    wReady = new Promise(function (res, rej) {
      try { worker = new Worker(abs('js/ai-worker.js')); } catch (e) { rej(e); return; }
      worker.onmessage = function (e) {
        const m = e.data;
        if (m.type === 'ready') res(worker);
        else if (m.type === 'error' && m.id == null) rej(new Error(m.msg));
        else if (m.id != null && waits[m.id]) { const w = waits[m.id]; delete waits[m.id]; if (m.type === 'out') w.res(m); else w.rej(new Error(m.msg)); }
      };
      worker.onerror = function (e) { rej(new Error(e.message || 'worker')); Object.keys(waits).forEach(function (k) { waits[k].rej(new Error('worker')); delete waits[k]; }); };
      const parts = []; for (let i = 0; i < NPARTS; i++) parts.push(partUrl(i));
      worker.postMessage({ type: 'init', parts: parts });
    });
    wReady.catch(function () { try { worker && worker.terminate(); } catch (e) {} worker = null; wReady = null; });
    return wReady;
  }
  function runJob(sr, data, t0) {
    return getWorker().then(function (w) {
      return new Promise(function (res, rej) { const id = ++seq; waits[id] = { res: res, rej: rej }; w.postMessage({ type: 'run', id: id, sr: sr, data: data, t0: t0 }, [data.buffer]); });
    });
  }

  /* ---------- Session：聞かせる回 1 回ぶん ---------- */
  function Session() {
    this.frames = [];        // { t, m }
    this.seg = null;         // いまの つながった音 { ps0（動画の秒）, sr, blocks:[Float32Array], base（blocks[0] の はじめが何サンプルめか）, len, done（計算ずみの秒）}
    this.queue = Promise.resolve();
    this.pending = 0;        // まだ計算していない秒
    this.failed = false;
    this.ms = 0; this.sec = 0;  // 計算にかかった時間と、計算した音の長さ
    this.rms = 0;
    getWorker().catch((e) => { this.failed = true; this.err = e; });
  }
  // マイクの音のかたまり（sr）と、そのかたまりの おわりの動画の秒
  Session.prototype.push = function (block, sr, psEnd) {
    if (this.failed) return;
    const dur = block.length / sr, ps0 = psEnd - dur;
    let s = this.seg;
    // とばした・もどした（0.35 秒より ずれた）→ 新しい つながり
    if (s && (s.sr !== sr || Math.abs(ps0 - (s.ps0 + s.len / sr)) > 0.35)) { this.close(); s = null; }
    if (!s) s = this.seg = { ps0: ps0, sr: sr, blocks: [], base: 0, len: 0, done: 0 };
    s.blocks.push(block); s.len += block.length;
    while (s.len / sr - s.done >= CH + PAD) this.job(s, s.done, s.done + CH);
  };
  // s の [a, b) 秒を計算する（前後 PAD 秒も渡して、まん中だけ使う）
  Session.prototype.job = function (s, a, b) {
    const sr = s.sr, w0 = Math.max(0, a - PAD), w1 = Math.min(s.len / sr, b + PAD);
    const i0 = Math.round(w0 * sr), i1 = Math.round(w1 * sr);
    const data = new Float32Array(Math.max(0, i1 - i0));
    let pos = s.base;
    for (let k = 0; k < s.blocks.length; k++) {
      const bl = s.blocks[k], b0 = pos, b1 = pos + bl.length;
      const x0 = Math.max(b0, i0), x1 = Math.min(b1, i1);
      if (x1 > x0) data.set(bl.subarray(x0 - b0, x1 - b0), x0 - i0);
      pos = b1;
    }
    s.done = b;
    // もう使わない音をすてる（つぎの のりしろの前まで）
    const keep = Math.round(Math.max(0, b - PAD) * sr);
    while (s.blocks.length && s.base + s.blocks[0].length <= keep) { s.base += s.blocks[0].length; s.blocks.shift(); }
    const ps0 = s.ps0, self = this, len = b - a, dlen = data.length / sr;   // data は Worker に渡すと空になるので、長さは先に
    this.pending += len;
    this.queue = this.queue.then(function () {
      if (self.failed || dlen < 0.5) return;
      return runJob(sr, data, w0).then(function (m) {
        self.ms += m.ms; self.sec += dlen;
        if (m.rms > self.rms) self.rms = m.rms;        // 入ってきた音のいちばん大きいところ（調べるとき用）
        for (let i = 0; i < m.f0.length; i++) {
          const tw = w0 + i * 0.01;                    // 窓の中の秒（1 コマめ＝窓のはじめ）
          if (tw < a || tw >= b) continue;
          const v = m.f0[i];
          self.frames.push({ t: ps0 + tw, m: v === v ? v : null });
        }
      }, function (e) { self.failed = true; self.err = e; });
    }).then(function () { self.pending -= len; });
  };
  Session.prototype.close = function () {
    const s = this.seg;
    if (!s) return;
    const end = s.len / s.sr;
    if (end - s.done >= 0.5) this.job(s, s.done, end);
    this.seg = null;
  };
  // のこりを計算して、結果（時間の順）を返す。だめなら null
  Session.prototype.finish = function () {
    this.close();
    const self = this;
    return this.queue.then(function () {
      if (self.failed) return null;
      self.frames.sort(function (x, y) { return x.t - y.t; });
      return self.frames;
    });
  };

  root.UTAi = { supported: supported, status: status, percent: percent, verify: verify, download: download, Session: Session, size: MODEL_SIZE, warm: function () { return getWorker(); },
    // 使いおわったら Worker を閉じて メモリ（400MB ほど）を返す
    release: function () { try { if (worker) worker.terminate(); } catch (e) {} worker = null; wReady = null; } };
})(typeof self !== 'undefined' ? self : this);
