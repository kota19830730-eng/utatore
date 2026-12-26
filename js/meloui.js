/* うたトレ：01 メロディ。曲と採点は tunes.js。アプリが 手本を鳴らす → 1 小節 数える → まねして歌う → 音ごとに採点。
   歌うあいだ アプリは 高さのない「拍の音」だけを鳴らす（自分の手本を マイクで拾って 合ったことに しないため）。
   調べ用：#sim=melo:ok（正しい歌声を 0.25 秒おくれで 実際の音の道に流す）／melo:low（半音低い）。通す道具＝tools/melo_run.js */
(function () {
  'use strict';
  const A = window.UTApp, $ = A.$, P = window.UTPitch, T = window.UTTunes;
  const Y = '#e4ff3c', W = '#f4f4f0', G1 = '#9a9a94', G2 = '#4a4a46', G3 = '#2a2a28', K = '#0c0c0c';
  // 記録は アプリの store の中（ほかの画面で 変わると 作り直されるので 毎回 もらう）
  function cfg() { const s = A.store(), m = s.melo || (s.melo = {}); m.mode = m.mode || 'echo'; m.speed = m.speed || 1; m.key = m.key || 0; m.last = m.last || {}; return m; }
  const test = A.sim === 'melo:ok' ? 0 : A.sim === 'melo:low' ? -1 : null;
  let ctx, an, S = null, last = null, demo = false;

  function show(n) { A.show(n); if (n === 'mlist') list(); $('scr-' + n).scrollTop = 0; }
  async function audio() {   // 見本の声（demo）は マイクを使わない
    if (!(await (demo ? A.startOut() : A.startAudio()))) { A.show('home'); return false; }
    ctx = A.ctx(); an = A.sink(); return true;
  }

  /* ---------- 曲をえらぶ ---------- */
  function list() {
    const nav = $('mTunes'); nav.textContent = '';
    T.TUNES.forEach(function (t) {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'it'; b.dataset.id = t.id;
      b.innerHTML = '<span class="it__t"><b></b><small></small></span><em></em>';
      b.querySelector('b').textContent = t.name; b.querySelector('small').textContent = ['', 'やさしい', 'ふつう', 'むずかしい'][t.level] + '・' + t.by;
      b.querySelector('em').innerHTML = cfg().last[t.id] == null ? '--' : cfg().last[t.id] + '<small>%</small>';
      b.addEventListener('click', function () { demo = false; open(t); }); nav.appendChild(b);
    });
    [['mSegMode', 'mode'], ['mSegSpeed', 'speed'], ['mSegKey', 'key']].forEach(function (q) { Array.prototype.forEach.call($(q[0]).children, function (b) { b.classList.toggle('is-on', b.dataset.v === String(cfg()[q[1]])); }); });
    $('mModeNote').textContent = cfg().mode === 'echo' ? '手本を1フレーズ聞いて、すぐまねして歌います。' : '最初の音だけ聞いて、拍の音に合わせて最後まで歌います。';
  }
  [['mSegMode', 'mode'], ['mSegSpeed', 'speed'], ['mSegKey', 'key']].forEach(function (q) { $(q[0]).addEventListener('click', function (e) { const v = e.target.dataset.v; if (!v) return; cfg()[q[1]] = q[1] === 'mode' ? v : +v; A.save(); list(); }); });
  async function open(t, only) {
    if (!(await audio())) return;
    if (!demo && test == null && A.store().base == null) A.measure(function () { start(t, only); }, function () { show('mlist'); });
    else start(t, only);
  }

  /* ---------- 時間わり（すべて 音の時計の秒） ---------- */
  function start(t, only) {
    const b = 60 / (t.bpm * cfg().speed), tn = T.tonic(t, demo || test != null ? 55 : A.store().base, cfg().key), r = T.range(t);
    const phs = only != null ? [only, only, only] : t.ph.map(function (_, i) { return i; }), echo = only != null || cfg().mode === 'echo';
    S = { t: t, only: only, b: b, lo: r.lo + tn, hi: r.hi + tn, segs: [], notes: [], res: [], frames: [], lag: null, t0: ctx.currentTime + 0.5, ev: [], out: ctx.createGain() };
    S.out.connect(ctx.destination);
    let x = 0;
    const add = function (type, i, beats) { const s = { type: type, i: i, a: x, z: x + beats * b }; S.segs.push(s); x = s.z; return s; };
    const click = function (a, beats) { for (let k = 0; k < beats; k++) S.ev.push({ at: a + k * b, k: 'c', acc: k % t.bar === 0 }); };
    phs.forEach(function (pi, i) {
      const q = T.notes(t.ph[pi]), ns = q.notes.map(function (n) { return { m: n.m + tn, s: n.s * b, e: n.e * b, w: n.w }; });
      S.notes.push(ns);
      if (echo) { const g = add('guide', i, q.beats); ns.forEach(function (n) { S.ev.push({ at: g.a + n.s, k: 'n', m: n.m, d: n.e - n.s }); }); }
      else if (!i) { const g = add('guide', i, t.bar); g.first = true; S.ev.push({ at: g.a, k: 'n', m: ns[0].m, d: b * 2 }); }
      if (echo || !i) { const c = add('count', i, t.bar); click(c.a, t.bar); }
      const s = add('sing', i, q.beats); s.ns = ns; click(s.a, q.beats);
      if (test != null) ns.forEach(function (n) { S.ev.push({ at: s.a + n.s + 0.25, k: 'v', m: n.m + test, d: n.e - n.s }); });
      if (echo || i === phs.length - 1) add('rest', i, t.bar);
    });
    S.ev.sort(function (p, q) { return p.at - q.at; });
    S.lat = Math.min(0.4, ctx.outputLatency || ctx.baseLatency || 0.05);
    $('mSongName').textContent = t.name; $('mPct').textContent = '--'; show('msing');
  }
  function tone(e) {
    const t = S.t0 + e.at, g = ctx.createGain(), d = Math.max(0.12, e.d - 0.04), v = e.k === 'v';
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.3, t + 0.02); g.gain.linearRampToValueAtTime(0.22, t + Math.min(0.25, d * 0.6)); g.gain.setValueAtTime(0.22, t + d - 0.04); g.gain.linearRampToValueAtTime(0, t + d);
    g.connect(v ? an : S.out);
    [[1, 'triangle', 1], [2, 'sine', 0.3], [3, 'sine', 0.12]].forEach(function (h) { const o = ctx.createOscillator(), q = ctx.createGain(); o.type = h[1]; o.frequency.value = P.toHz(e.m) * h[0]; q.gain.value = h[2]; o.connect(q); q.connect(g); o.start(t); o.stop(t + d + 0.03); });
  }
  let nz = null;
  function tick1(e) {   // 拍の音：高さのない「チッ」
    if (!nz) { nz = ctx.createBuffer(1, ctx.sampleRate * 0.04, ctx.sampleRate); const a = nz.getChannelData(0); for (let i = 0; i < a.length; i++) a[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / a.length, 3); }
    const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(); s.buffer = nz; f.type = 'highpass'; f.frequency.value = 2500; g.gain.value = e.acc ? 0.7 : 0.35;
    s.connect(f); f.connect(g); g.connect(S.out); s.start(S.t0 + e.at);
  }
  function fake(t) {   // 見本の声
    const s = S.segs.filter(function (q) { return q.type === 'sing' && t >= q.a && t < q.z + 0.2; })[0]; if (!s) return null;
    const u = t - s.a - 0.15; let r = null;
    s.ns.forEach(function (n, k) { if (u >= n.s && u < n.e - 0.05) { const w = (k * 7 + s.i * 5) % 9; r = n.m + 0.13 * Math.sin(t * 30) + (w === 4 ? -0.95 : w === 8 ? 0.8 : 0.05) - 0.9 * Math.exp(-(u - n.s) / 0.05); } });
    return r;
  }
  function judge(s) {
    s.done = true;
    const fr = S.frames.filter(function (f) { return f.t >= s.a - 0.2 && f.t <= s.z + 0.5; }).map(function (f) { return { t: f.t - s.a, m: f.m }; });
    const r = T.judge(s.ns, fr, S.lat + 0.08); s.r = r; if (r.ok) S.lag = r.lag; S.res.push(r);
    let ok = 0, n = 0; S.res.forEach(function (q) { ok += q.ok; n += q.n; }); $('mPct').textContent = Math.round(ok / n * 100);
  }
  function say(t, ok) { const e = $('mSay'); if (e.textContent !== t) e.textContent = t; e.classList.toggle('is-ok', !!ok); }

  A.tickers.msing = function () {
    if (!S) return;
    const t = ctx.currentTime - S.t0;
    while (S.ev.length && S.ev[0].at < t + 0.3) { const e = S.ev.shift(); if (e.k === 'c') tick1(e); else tone(e); }
    const f = { t: t - 1024 / ctx.sampleRate, m: demo ? fake(t) : A.pitch() };
    S.frames.push(f);
    S.segs.forEach(function (s) { if (s.type === 'sing' && !s.done && t > s.z + 0.5) judge(s); });
    const u = t - S.lat, seg = S.segs.filter(function (s) { return u < s.z; })[0];
    if (!seg || (seg === S.segs[S.segs.length - 1] && u > seg.a + Math.max(1.5, S.b * 2))) { finish(); return; }
    S.u = u; S.seg = seg;
    $('mPhTxt').textContent = (S.only != null ? 'フレーズ' + (S.only + 1) + '　' : '') + (seg.i + 1) + ' / ' + S.notes.length + (S.only != null ? '回' : '');
    if (seg.type === 'guide') say(seg.first ? '最初の音' : '聞く');
    else if (seg.type === 'count') say('歌う準備　' + Math.max(1, Math.ceil((seg.z - u) / S.b)));
    else if (seg.type === 'sing') say('歌う', true);
    else { const s = S.segs.filter(function (q) { return q.type === 'sing' && q.i === seg.i; })[0]; if (s.r) say(s.r.ok === s.r.n ? '全部一致' : s.r.n + '音中 ' + s.r.ok + '音 一致', s.r.ok >= s.r.n * 0.8); }
    draw();
  };

  /* ---------- 絵 ---------- */
  function draw() {
    const cv = $('mLane'), d = Math.min(3, devicePixelRatio || 1), w = cv.clientWidth, h = cv.clientHeight; if (!w) return;
    if (cv.width !== Math.round(w * d) || cv.height !== Math.round(h * d)) { cv.width = Math.round(w * d); cv.height = Math.round(h * d); }
    const c = cv.getContext('2d'); c.setTransform(d, 0, 0, d, 0, 0); c.clearRect(0, 0, w, h);
    const seg = S.seg, ns = S.notes[seg.i], sing = S.segs.filter(function (q) { return q.type === 'sing' && q.i === seg.i; })[0], len = sing.z - sing.a;
    const x0 = 16, xw = w - 32, X = function (t) { return x0 + xw * t / len; };
    const lo = S.lo - 2.5, hi = S.hi + 2.5, u1 = h / (hi - lo), YY = function (m) { return h - (m - lo) * u1; }, bh = Math.min(38, Math.max(u1, 20));
    c.strokeStyle = G3; c.lineWidth = 1; for (let m = Math.ceil(lo); m <= hi; m++) { const y = Math.round(YY(m)) + 0.5; c.beginPath(); c.moveTo(0, y); c.lineTo(w, y); c.stroke(); }
    const pos = seg.type === 'guide' || seg.type === 'sing' ? S.u - seg.a : seg.type === 'count' ? 0 : null;
    const jf = getComputedStyle(document.body).fontFamily; c.textAlign = 'center'; c.textBaseline = 'middle';
    ns.forEach(function (n, k) {
      const x = X(n.s) + 1.5, bw = X(n.e) - X(n.s) - 3, y = YY(n.m), r = sing.r && sing.r.res[k];
      const on = seg.type === 'guide' && !seg.first && pos >= n.s && pos < n.e;
      let fill = G2, ink = W; if (on) { fill = W; ink = K; } if (r) { if (r.r === 'ok') { fill = Y; ink = K; } else fill = null; }
      if (fill) { c.fillStyle = fill; c.fillRect(x, y - bh / 2, bw, bh); } else { c.fillStyle = K; c.fillRect(x, y - bh / 2, bw, bh); c.strokeStyle = r.r === 'none' ? G2 : W; c.lineWidth = 2; c.strokeRect(x + 1, y - bh / 2 + 1, bw - 2, bh - 2); }
      // 文字は バーの上（歌った線と重ならないように）。外れた音は バーの中に 高／低／−
      c.font = '900 ' + Math.min(18, (bw + 3) / n.w.length) + 'px ' + jf; c.fillStyle = r && r.r === 'ok' ? Y : W; c.fillText(n.w, x + bw / 2, y - bh / 2 - 13);
      if (r && r.r !== 'ok') { c.font = '900 ' + Math.min(15, bw * 0.8) + 'px ' + jf; c.fillStyle = r.r === 'none' ? G1 : W; c.fillText(r.r === 'none' ? '−' : r.r === 'hi' ? '高' : '低', x + bw / 2, y + 0.5); }
    });
    // 声のあと
    const lag = S.lag != null ? S.lag : S.lat + 0.08; let pv = null, dot = null; const sg = [];
    if (seg.type === 'sing' || seg.type === 'rest') S.frames.forEach(function (f) {
      const p = f.t - (sing.r ? sing.r.lag : lag) - sing.a; if (p < 0 || p > len || f.m == null) { pv = null; return; }
      let tg = null; ns.forEach(function (n) { if (p >= n.s - 0.05 && p < n.e) tg = n.m; });
      const mid = tg != null ? tg : (S.lo + S.hi) / 2, m = mid + T.fold(f.m - mid);
      const q = { x: X(p), y: YY(Math.max(lo + 0.3, Math.min(hi - 0.3, m))), ok: tg != null && Math.abs(m - tg) <= T.TOL };
      if (pv && Math.abs(pv.y - q.y) < u1 * 2) sg.push([pv, q]);
      pv = q; dot = f.t > S.frames[S.frames.length - 1].t - 0.15 ? q : null;
    });
    c.lineCap = 'round';
    [0, 1].forEach(function (z) { sg.forEach(function (g) { c.strokeStyle = z ? (g[1].ok ? Y : W) : K; c.lineWidth = z ? 4 : 9; c.beginPath(); c.moveTo(g[0].x, g[0].y); c.lineTo(g[1].x, g[1].y); c.stroke(); }); });
    if (pos != null) { c.fillStyle = seg.type === 'sing' ? Y : W; c.fillRect(X(pos) - 1, 0, 2, h); }
    if (dot && seg.type === 'sing') { c.fillStyle = K; c.beginPath(); c.arc(dot.x, dot.y, 11, 0, 7); c.fill(); c.fillStyle = dot.ok ? Y : W; c.beginPath(); c.arc(dot.x, dot.y, 8, 0, 7); c.fill(); }
  }

  /* ---------- 結果 ---------- */
  function stop() { if (S) { try { S.out.disconnect(); } catch (e) {} } S = null; }
  function finish() {
    const s = S; S.segs.forEach(function (q) { if (q.type === 'sing' && !q.done) judge(q); }); stop();
    const c = { ok: 0, hi: 0, lo: 0, none: 0 }; let n = 0; s.res.forEach(function (r) { r.res.forEach(function (x) { c[x.r]++; n++; }); });
    const pct = Math.round(c.ok / n * 100), sh = s.res.filter(function (r) { return r.shift; });
    last = { t: s.t, only: s.only }; window.UTResult = { pct: pct, c: c, n: n, lags: s.res.map(function (r) { return r.lag; }), shifts: s.res.map(function (r) { return r.shift; }) };
    if (!demo && test == null && s.only == null) { const m = cfg(); m.last[s.t.id] = pct; m.recent = { name: s.t.name, pct: pct }; A.save(); }
    $('mResNum').textContent = pct; $('mResName').textContent = s.t.name + (s.only != null ? '・フレーズ' + (s.only + 1) : '') + (demo ? '（見本の声）' : '');
    $('mResRows').innerHTML = [['合った音', c.ok + ' / ' + n], ['高かった音', c.hi], ['低かった音', c.lo], ['声が入らなかった音', c.none]].map(function (r) { return '<div class="sres__row"><span>' + r[0] + '</span><b>' + r[1] + '</b></div>'; }).join('');
    const o = sh.length ? P.median(sh.map(function (r) { return r.shift; })) : 0;
    $('mResHint').textContent = c.none > n * 0.5 ? '声があまり入りませんでした。スマホを口に近づけて歌ってください。'
      : sh.length >= s.res.length / 2 && Math.round(o) ? 'メロディの形は合っています。全体に' + Math.abs(Math.round(o)) + '半音ほど' + (o < 0 ? '低い' : '高い') + 'ので、最初の音をよく聞いて合わせてみましょう。'
      : pct >= 90 ? 'とてもよく合っています。次は「通して歌う」か、一つ難しい曲へ。'
      : c.lo > c.hi * 1.5 && c.lo > 1 ? '外れた音は、低くなることが多いようです。少し高めを狙ってみましょう。'
      : c.hi > c.lo * 1.5 && c.hi > 1 ? '外れた音は、高くなることが多いようです。力を抜いて歌ってみましょう。'
      : pct >= 60 ? '点の低いフレーズだけを、下から選んで練習すると早く伸びます。' : '「ゆっくり」にして、1フレーズずつ練習してみましょう。';
    const box = $('mPhs'); box.textContent = '';
    s.res.forEach(function (r, i) {
      const pi = s.only != null ? s.only : i, b = document.createElement('button'); b.type = 'button'; b.className = 'pick';
      const a = document.createElement('span'), v = document.createElement('b'); a.textContent = (s.only != null ? (i + 1) + '回目　' : (i + 1) + '　') + s.notes[i].map(function (q) { return q.w; }).join(''); v.textContent = r.ok + '/' + r.n; b.appendChild(a); b.appendChild(v);
      b.addEventListener('click', function () { open(s.t, pi); }); box.appendChild(b);
    });
    show('mres');
  }
  $('mBtnStop').addEventListener('click', function () { stop(); show('mlist'); });
  $('mBtnList').addEventListener('click', function () { show('mlist'); });
  $('mBtnAgain').addEventListener('click', function () { open(last.t, last.only); });
  $('mBtnBack').addEventListener('click', function () { A.show('home'); });
  $('btnMelo').addEventListener('click', function () { show('mlist'); });
  $('mBtnRe').addEventListener('click', async function () { demo = false; if (await audio()) A.measure(function () { show('mlist'); }, function () { show('mlist'); }); });
  $('mBtnDemo').addEventListener('click', function () { demo = true; open(T.TUNES[T.TUNES.length - 1]); });
  document.addEventListener('visibilitychange', function () { if (document.hidden && S) { stop(); show('mlist'); } });
  window.addEventListener('resize', function () { if (S && S.seg) draw(); });
})();
