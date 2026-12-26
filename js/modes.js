/* うたトレ：03 まっすぐのばす（安定感）／04 リズムに乗る（リズム感）／共通のけっか画面／はじめの画面の「前回」。
   計算は train.js。テスト用：#sim=steady:run／steady:res／rhythm:run／rhythm:res（にせの声・にせのタップ） */
(function () {
  'use strict';
  const A = window.UTApp, $ = A.$, TR = window.UTTrain, P = window.UTPitch;
  const C = { line: '#2a2a28', line2: '#4a4a46', ink: '#f4f4f0', mute: '#9a9a94', dim: '#6e6e69', amber: '#8a8a84', ok: '#e4ff3c' };   // amber＝ずれ（灰）・ok＝合っている（黄）
  const MONO = '"Barlow Condensed", "Arial Narrow", sans-serif';

  // canvas を 画面の 大きさに 合わせる（くっきり 描く）
  function Surface(cv) {
    let w = 0, h = 0, d = 1;
    return {
      fit: function () { const r = cv.getBoundingClientRect(); d = Math.min(3, window.devicePixelRatio || 1); w = r.width; h = r.height; cv.width = Math.round(w * d); cv.height = Math.round(h * d); },
      begin: function () { if (!w || Math.abs(cv.clientWidth - w) > 1 || Math.abs(cv.clientHeight - h) > 1) this.fit(); const c = cv.getContext('2d'); c.setTransform(d, 0, 0, d, 0, 0); c.clearRect(0, 0, w, h); c.shadowBlur = 0; return { c: c, w: w, h: h }; }
    };
  }
  function sans() { return getComputedStyle(document.body).fontFamily; }
  function last(a) { return a && a.length ? a[a.length - 1] : null; }
  function today() { return new Date().toISOString().slice(0, 10); }
  function pushLog(name, rec) { const st = A.store(), log = st[name] || (st[name] = []); log.push(rec); if (log.length > 200) log.shift(); A.save(); }

  /* ---------- 共通のけっか画面 ---------- */
  const outS = Surface($('outPlot'));
  let outAgain = null, outPlot = null, outExtra = null;
  function out(o) {
    $('outLbl').textContent = o.label;
    $('outHead').innerHTML = o.head;
    const rt = $('outRate'); rt.textContent = o.rate || ''; rt.hidden = !o.rate;
    const box = $('outRows'); box.innerHTML = '';
    (o.rows || []).forEach(function (r) {
      const div = document.createElement('div'); div.className = 'sres__row';
      const k = document.createElement('span'); k.textContent = r.k;
      if (r.note) { const s = document.createElement('small'); s.textContent = r.note; k.appendChild(s); }
      const v = document.createElement('b'); v.textContent = r.v; if (r.ok) v.className = 'is-ok';
      div.appendChild(k); div.appendChild(v); box.appendChild(div);
    });
    box.hidden = !(o.rows && o.rows.length);
    $('outHint').textContent = o.hint || '';
    $('outFine').textContent = o.fine || '';
    $('btnOutAgain').textContent = o.againLabel || 'もう一度';
    outAgain = o.again; outPlot = o.plot || null;
    outExtra = o.extraLabel ? o.extra : null;
    const ex = $('btnOutExtra'); ex.textContent = o.extraLabel || ''; ex.hidden = !o.extraLabel;
    $('outPlotBox').hidden = !outPlot;
    $('outPlotBox').style.height = (o.plotH || 84) + 'px';
    A.show('out');
    if (outPlot) requestAnimationFrame(function () { outS.fit(); outPlot(outS.begin()); });
  }
  window.UTOut = out;   // songui.js（ガイドのできあがり）も使う
  $('btnOutAgain').addEventListener('click', function () { if (outAgain) outAgain(); });
  $('btnOutExtra').addEventListener('click', function () { if (outExtra) outExtra(); });
  $('btnOutHome').addEventListener('click', function () { A.show('home'); });

  /* ---------- はじめの画面：前回のきろく ---------- */
  window.UTHome = function () {
    const st = A.sim && /demo/.test(location.hash) ? { songLog: [{ rate: 72 }], log: [{ ok: 4, n: 5 }], steadyLog: [{ wobble: 18 }], rhythmLog: [{ sd: 31 }], melo: { recent: { name: 'ふるさと', pct: 78 } } } : A.store();
    const s = last(st.songLog), m = last(st.log), sd = last(st.steadyLog), r = last(st.rhythmLog);
    function put(id, v, unit) { $(id).textContent = v == null ? '--' : v; const u = $(id + 'U'); if (u) u.textContent = v == null ? '' : unit; }
    put('recSong', s ? s.rate : null, '% 一致');
    const me = st.melo && st.melo.recent;
    put('recMelo', me ? me.pct : null, '% 一致');
    $('recMeloLbl').textContent = me ? '前回　' + me.name : '記録なし';
    put('recMatch', m ? m.ok : null, m ? '/' + m.n : '');
    put('recSteady', sd ? '±' + sd.wobble : null, 'CENT');
    put('recRhythm', r ? '±' + r.sd : null, 'MS');
  };
  window.UTHome();

  /* ====================================================================
     03 まっすぐのばす：すきな高さで「あー」を 8 秒。ゆれ（±セント）と、だんだん上がる/下がるを はかる。
     お手本の音は ない（音程が にがてでも できる）。声が 出て 0.6 秒の 高さを まん中に する。
     ==================================================================== */
  const ROUNDS = 3, TARGET_MS = 8000, MIN_MS = 3000, LOCK_MS = 600, BAND = 20, SPAN = 110;
  const stS = Surface($('steadyLane'));
  let ST = null;

  function steadyStart() {
    ST = { i: 0, rounds: [] };
    A.show('steady');
    requestAnimationFrame(function () { stS.fit(); });
    steadyRound();
  }
  function steadyRound() {
    Object.assign(ST, { phase: 'wait', pts: [], lockBuf: [], silent: 0, center: null, onsetAt: 0, holdAt: 0, at: A.now(), live: null });
    $('steadyRound').textContent = (ST.i + 1) + ' / ' + ROUNDS;
    $('steadyNum').textContent = '--';
    $('steadyNumBox').classList.remove('is-ok');
    $('steadyFill').style.width = '0';
    stSay('好きな高さで声を伸ばす', false);
  }
  function stSay(t, ok) { const el = $('steadySay'); if (el.textContent !== t) el.textContent = t; el.classList.toggle('is-ok', !!ok); }
  function steadyFake(t) {
    const e = (t - ST.at) / 1000;
    if (e < 0.5) return null;
    return 57 + (14 * Math.sin(e * 8.3) + 5 * Math.sin(e * 21) - 2.5 * e) / 100;
  }
  A.tickers.steady = function (dt) {
    if (!ST) return;
    const t = A.now();
    const m = A.sim.indexOf('steady') === 0 ? steadyFake(t) : A.pitch();
    if (ST.phase === 'wait') {
      if (m != null) { ST.phase = 'lock'; ST.onsetAt = t; ST.lockBuf = [m]; ST.silent = 0; }
    } else if (ST.phase === 'lock') {
      if (m == null) { ST.silent += dt; if (ST.silent > 300) ST.phase = 'wait'; }
      else {
        ST.silent = 0; ST.lockBuf.push(m);
        if (t - ST.onsetAt >= LOCK_MS) {
          ST.center = P.median(ST.lockBuf.slice(Math.floor(ST.lockBuf.length / 2)));   // 出だしの しゃくりは 入れない
          ST.phase = 'hold'; ST.holdAt = t; ST.pts = [];
          stSay('そのまま、まっすぐ', false);
        }
      }
    } else if (ST.phase === 'hold') {
      let c = m == null ? null : (m - ST.center) * 100;
      if (c != null && Math.abs(c) > 300) c = null;   // 1オクターブの 読みちがいは すてる
      const el = t - ST.holdAt;
      ST.pts.push({ t: el, c: c });
      ST.silent = c == null ? ST.silent + dt : 0;
      $('steadyFill').style.width = Math.min(100, el / TARGET_MS * 100) + '%';
      if (el > 1000) {
        const r = TR.steady(ST.pts);
        if (r.wobble != null) { ST.live = r.wobble; $('steadyNum').textContent = Math.round(r.wobble); $('steadyNumBox').classList.toggle('is-ok', r.wobble <= BAND); }
      }
      if (c != null) stSay(Math.abs(c) <= BAND ? 'そのまま、まっすぐ' : c > 0 ? '上がっている' : '下がっている', Math.abs(c) <= BAND);
      if (ST.silent > 450) {
        if (el - ST.silent >= MIN_MS) steadyDone();
        else { steadyRound(); stSay('もう一度。長く伸ばす', false); }
      } else if (el >= TARGET_MS) steadyDone();
    }
    steadyDraw();
  };
  function steadyDone() {
    const r = TR.steady(ST.pts);
    ST.phase = 'done';
    ST.rounds.push({ ms: r.ms, wobble: r.wobble, drift: r.drift, pts: ST.pts });
    $('steadyFill').style.width = '100%';
    stSay('揺れ ±' + Math.round(r.wobble) + ' セント', r.wobble <= BAND);
    if (r.wobble <= BAND) A.chime();
    const st = ST;
    setTimeout(function () {
      if (ST !== st || A.screen() !== 'steady') return;
      ST.i++;
      if (ST.i >= ROUNDS) steadyResult(); else steadyRound();
    }, 1900);
  }
  function yC(c, h) { return h / 2 - Math.max(-SPAN, Math.min(SPAN, c)) / SPAN * (h / 2 - 12); }
  function traceSteady(c, pts, x0, x1, h, wide) {
    c.lineWidth = wide; c.lineCap = 'round'; c.lineJoin = 'round';
    let prev = null;
    pts.forEach(function (p) {
      if (p.c == null) { prev = null; return; }
      const x = x0 + (x1 - x0) * p.t / TARGET_MS, y = yC(p.c, h), ok = Math.abs(p.c) <= BAND;
      if (prev) { c.strokeStyle = ok ? C.ok : C.amber; c.beginPath(); c.moveTo(prev.x, prev.y); c.lineTo(x, y); c.stroke(); }
      prev = { x: x, y: y, ok: ok };
    });
    return prev;
  }
  function gridSteady(c, w, h) {
    c.fillStyle = 'rgba(228,255,60,.13)'; c.fillRect(0, yC(BAND, h), w, yC(-BAND, h) - yC(BAND, h));
    c.font = '700 12px ' + MONO; c.textBaseline = 'middle'; c.textAlign = 'right';
    [-100, -50, 0, 50, 100].forEach(function (v) {
      const y = Math.round(yC(v, h)) + 0.5;
      c.strokeStyle = v === 0 ? C.line2 : C.line; c.lineWidth = 1;
      c.beginPath(); c.moveTo(0, y); c.lineTo(w, y); c.stroke();
      if (v && (h > 240 || Math.abs(v) === 50)) { c.fillStyle = C.dim; c.fillText((v > 0 ? '+' : '') + v, w - 10, y - 8); }
    });
  }
  function steadyDraw() {
    if (!ST || A.screen() !== 'steady') return;
    const s = stS.begin(), c = s.c, w = s.w, h = s.h;
    gridSteady(c, w, h);
    const x0 = 22, x1 = w - 44;
    // 8 秒の めもり
    c.fillStyle = C.dim; c.font = '700 12px ' + MONO; c.textAlign = 'center'; c.textBaseline = 'bottom';
    for (let k = 0; k <= 8; k += 2) { const x = x0 + (x1 - x0) * k / 8; c.fillRect(Math.round(x), h - 6, 1, 6); if (k) c.fillText(k + 's', x, h - 8); }
    if (ST.phase !== 'hold' && ST.phase !== 'done') return;
    const end = traceSteady(c, ST.pts, x0, x1, h, 5);
    if (end && ST.phase === 'hold') {
      c.fillStyle = end.ok ? C.ok : C.ink;
      
      c.beginPath(); c.arc(end.x, end.y, 9, 0, Math.PI * 2); c.fill();
      c.shadowBlur = 0;
    }
  }
  function steadyResult() {
    const rs = ST.rounds;
    const wob = rs.reduce(function (a, r) { return a + r.wobble; }, 0) / rs.length;
    const drift = rs.reduce(function (a, r) { return a + r.drift; }, 0) / rs.length;
    const rate = wob <= 10 ? '非常に安定' : wob <= BAND ? '安定している' : wob <= 35 ? 'やや揺れる' : '揺れが大きい';
    let hint = wob <= 10 ? '伸ばす音が非常にまっすぐです。'
      : wob <= BAND ? 'まっすぐに聞こえる声です。息を同じ強さで出し続けると、さらに安定します。'
      : wob <= 35 ? '少し揺れています。お腹に力を入れて、息を細く長く出してみましょう。'
      : '揺れが大きめです。小さめの声で、楽な高さから試してみましょう。';
    if (drift <= -25) hint += '伸ばすうちに音が下がる癖があります。最後まで息を保つことを意識しましょう。';
    else if (drift >= 25) hint += '伸ばすうちに音が上がる癖があります。力を入れすぎないようにしましょう。';
    pushLog('steadyLog', { at: today(), wobble: Math.round(wob), drift: Math.round(drift) });
    const rounds = rs;
    ST = null;
    out({
      label: '03 ・ SUSTAIN',
      head: '<span>揺れ</span><b>±' + Math.round(wob) + '</b><small>CENT</small>',
      rate: rate, warn: wob > BAND,
      rows: rounds.map(function (r, i) {
        return { k: (i + 1) + '回目　' + (r.ms / 1000).toFixed(1) + '秒', v: '±' + Math.round(r.wobble), ok: r.wobble <= BAND,
          note: r.drift <= -25 ? '徐々に下がった（' + Math.round(r.drift) + '）' : r.drift >= 25 ? '徐々に上がった（+' + Math.round(r.drift) + '）' : '' };
      }),
      plot: function (s) {
        gridSteady(s.c, s.w, s.h);
        rounds.forEach(function (r, i) { s.c.globalAlpha = i === rounds.length - 1 ? 1 : 0.45; traceSteady(s.c, r.pts, 22, s.w - 44, s.h, 2); });
        s.c.globalAlpha = 1;
      },
      plotH: 170,
      hint: hint,
      fine: '100セントで半音1つ分。±20セント以内なら、まっすぐに聞こえます。ビブラートも揺れとして数えます。',
      again: async function () { if (await A.startAudio()) steadyStart(); }
    });
  }
  $('btnSteady').addEventListener('click', async function () { if (await A.startAudio()) steadyStart(); });
  $('btnSteadyEnd').addEventListener('click', function () { ST = null; A.show('home'); });

  /* ====================================================================
     04 リズムに乗る：クリックに合わせて画面をタップ。4拍 聞いて、16拍 たたく。
     ばらつき（タップごとの ずれの そろい方）を 主に 見る。平均の ずれは 端末の 音の おくれで 数十ms くるう。
     ==================================================================== */
  const COUNT_IN = 4, BEATS = 16, RANGE_MS = 200;
  const rhS = Surface($('rhythmLane'));
  let RH = null, bpm = 95;

  function rhythmOpen() {
    RH = { phase: 'ready', taps: [], flash: 0, lastOff: null };
    $('rhythmSeg').classList.remove('is-lock');
    $('btnRhythmGo').hidden = false;
    $('rhythmCount').textContent = '0 / ' + BEATS;
    rhSay('テンポを選んで開始', false);
    A.show('rhythm');
    requestAnimationFrame(function () { rhS.fit(); rhythmDraw(); });
  }
  function rhSay(t, ok) { const el = $('rhythmSay'); if (el.textContent !== t) el.textContent = t; el.classList.toggle('is-ok', !!ok); }
  function rhythmGo() {
    const ctx = A.ctx();
    RH = { phase: 'run', taps: [], flash: 0, lastOff: null, iv: 60000 / bpm, next: 0, simNext: COUNT_IN };
    RH.fake = A.sim.indexOf('rhythm') === 0;
    if (!RH.fake && ctx) RH.t0 = ctx.currentTime + 0.35;      // 音の 時計で 1拍めの 時こく
    RH.p0 = A.now() + 350;                                     // 画面の 時計（にせの とき・音が ない とき）
    $('rhythmSeg').classList.add('is-lock');
    $('btnRhythmGo').hidden = true;
    rhSay('聞く', false);
  }
  // k 拍めが 耳に とどく 時こく（画面の 時計・ミリ秒）
  function beatAt(k) {
    const ctx = A.ctx();
    if (RH.fake || !ctx || RH.t0 == null) return RH.p0 + k * RH.iv;
    const bt = RH.t0 + k * RH.iv / 1000;
    try {
      const ts = ctx.getOutputTimestamp ? ctx.getOutputTimestamp() : null;
      if (ts && ts.contextTime > 0 && ts.performanceTime > 0) return ts.performanceTime + (bt - ts.contextTime) * 1000;
    } catch (e) {}
    return performance.now() + (bt - ctx.currentTime) * 1000 + ((ctx.outputLatency || ctx.baseLatency || 0) * 1000);
  }
  function click(time, accent) {
    const ctx = A.ctx(); if (!ctx) return;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'triangle'; o.frequency.value = accent ? 1760 : 1175;
    g.gain.setValueAtTime(0.0001, time); g.gain.linearRampToValueAtTime(accent ? 0.5 : 0.36, time + 0.003); g.gain.exponentialRampToValueAtTime(0.0001, time + 0.07);
    o.connect(g); g.connect(ctx.destination); o.start(time); o.stop(time + 0.09);
  }
  A.tickers.rhythm = function () {
    if (!RH) return;
    if (RH.phase === 'run') {
      const ctx = A.ctx(), total = COUNT_IN + BEATS;
      if (!RH.fake && ctx && RH.t0 != null) {
        while (RH.next < total && RH.t0 + RH.next * RH.iv / 1000 < ctx.currentTime + 0.3) { click(RH.t0 + RH.next * RH.iv / 1000, RH.next % 4 === 0); RH.next++; }
      }
      const now = performance.now(), k = Math.floor((now - beatAt(0)) / RH.iv);
      RH.k = k;
      if (k < COUNT_IN) rhSay(k < 0 ? '聞く' : '聞く　' + (COUNT_IN - k), false);
      else if (!RH.taps.length && k < COUNT_IN + 2) rhSay('タップ', false);
      $('rhythmCount').textContent = Math.max(0, Math.min(BEATS, k - COUNT_IN + 1)) + ' / ' + BEATS;
      if (RH.fake) {   // にせの タップ
        while (RH.simNext < total && now >= beatAt(RH.simNext) + 60) { const j = RH.simNext - COUNT_IN; addTap(j, 34 * Math.sin(j * 2.3) - 12 + (j === 6 ? 90 : 0)); RH.simNext++; }
      }
      if (now > beatAt(total - 1) + RH.iv * 0.6) { rhythmResult(); return; }
    }
    rhythmDraw();
  };
  function addTap(j, off) {
    RH.taps.push({ k: j, off: off });
    RH.lastOff = off; RH.flash = performance.now();
    const good = Math.abs(off) <= TR.GOOD_MS;
    rhSay(good ? 'ジャスト' : off < 0 ? '早い' : '遅い', good);
  }
  $('rhythmPad').addEventListener('pointerdown', function (e) {
    if (!RH || RH.phase !== 'run' || RH.fake) return;
    e.preventDefault();
    let t = e.timeStamp;
    const now = performance.now();
    if (!(t > 0) || Math.abs(t - now) > 500) t = now;     // 古い ブラウザの 時こくは 信じない
    const b0 = beatAt(COUNT_IN);
    const j = Math.round((t - b0) / RH.iv);
    if (j < 0 || j >= BEATS) return;
    addTap(j, t - (b0 + j * RH.iv));
  });
  function gaugeX(off, w) { return w / 2 + Math.max(-RANGE_MS, Math.min(RANGE_MS, off)) / RANGE_MS * (w / 2 - 26); }
  function drawGauge(c, w, y, taps, hl) {
    const g0 = gaugeX(-TR.GOOD_MS, w), g1 = gaugeX(TR.GOOD_MS, w);
    c.fillStyle = 'rgba(228,255,60,.13)'; c.fillRect(g0, y - 22, g1 - g0, 44);
    c.strokeStyle = C.line2; c.lineWidth = 1; c.beginPath(); c.moveTo(20, y + 0.5); c.lineTo(w - 20, y + 0.5); c.stroke();
    c.fillStyle = C.mute; c.fillRect(Math.round(w / 2), y - 26, 1, 52);
    c.font = '700 11px ' + sans(); c.fillStyle = C.dim; c.textBaseline = 'top';
    c.textAlign = 'left'; c.fillText('早い', 22, y + 30);
    c.textAlign = 'right'; c.fillText('遅い', w - 22, y + 30);
    taps.forEach(function (t, i) {
      const good = Math.abs(t.off) <= TR.GOOD_MS, isLast = hl && i === taps.length - 1;
      c.globalAlpha = isLast || !hl ? 1 : 0.4;
      c.fillStyle = good ? C.ok : C.amber;
      
      const x = gaugeX(t.off, w);
      c.fillRect(Math.round(x) - (isLast ? 2 : 1), y - (isLast ? 22 : 14), isLast ? 4 : 2, isLast ? 44 : 28);
      c.shadowBlur = 0;
    });
    c.globalAlpha = 1;
  }
  function rhythmDraw() {
    if (!RH || A.screen() !== 'rhythm') return;
    const s = rhS.begin(), c = s.c, w = s.w, h = s.h;
    const now = performance.now(), run = RH.phase === 'run';
    // 4つの ランプ（小節の 何拍めか）
    const k = run ? RH.k : -1, ly = 30;
    for (let i = 0; i < 4; i++) {
      const on = run && k >= 0 && ((k % 4) + 4) % 4 === i, x = w / 2 + (i - 1.5) * 30;
      c.fillStyle = on ? C.ink : C.line2; c.beginPath(); c.arc(x, ly, on ? 6 : 4, 0, Math.PI * 2); c.fill();
    }
    // たたく まと：拍に 向かって 輪が ちぢむ
    const cy = h * 0.43, R = Math.min(w, h) * 0.2;
    if (run) {
      const b0 = beatAt(0), ph = ((now - b0) / RH.iv % 1 + 1) % 1;     // 0＝拍の しゅんかん
      c.strokeStyle = C.line2; c.lineWidth = 1.5;
      c.beginPath(); c.arc(w / 2, cy, R + (1 - ph) * R * 1.3, 0, Math.PI * 2); c.stroke();
    }
    const fl = Math.max(0, 1 - (now - RH.flash) / 260), good = RH.lastOff != null && Math.abs(RH.lastOff) <= TR.GOOD_MS;
    c.lineWidth = 4; c.strokeStyle = fl > 0 ? (good ? C.ok : C.amber) : C.mute;
    
    c.beginPath(); c.arc(w / 2, cy, R, 0, Math.PI * 2); c.stroke();
    c.shadowBlur = 0;
    if (fl > 0) { c.globalAlpha = fl * 0.22; c.fillStyle = good ? C.ok : C.amber; c.beginPath(); c.arc(w / 2, cy, R, 0, Math.PI * 2); c.fill(); c.globalAlpha = 1; }
    c.fillStyle = run && k >= COUNT_IN ? C.ink : C.mute; c.textAlign = 'center'; c.textBaseline = 'middle';
    if (run && k < COUNT_IN) { c.font = 'italic 800 ' + Math.round(R * 1.1) + 'px ' + MONO; c.fillText(k < 0 ? '' : String(COUNT_IN - k), w / 2, cy + 2); }
    else { c.font = '900 ' + Math.round(R * 0.34) + 'px ' + sans(); c.fillText('タップ', w / 2, cy); }
    drawGauge(c, w, h - 74, RH.taps, true);
  }
  function rhythmResult() {
    const q = TR.rhythm(BEATS, RH.taps, RH.iv), taps = RH.taps.slice(), usedBpm = bpm;
    RH = null;
    const again = async function () { if (await A.startAudio()) rhythmOpen(); };
    if (q.hit < BEATS / 2) {
      out({ label: '04 ・ RHYTHM', head: '<em>タップが少なかったようです</em>', rate: '', rows: [{ k: 'タップできた数', v: q.hit + ' / ' + BEATS }],
        hint: '音が鳴るたびに、画面の中央を1回タップします。音が聞こえないときは、音量を上げてください。', again: again });
      return;
    }
    const sd = Math.round(q.sd), mean = Math.round(q.mean);
    const rate = sd <= 25 ? '非常に正確' : sd <= 45 ? '安定している' : sd <= 70 ? 'ややばらつく' : 'ばらつきが大きい';
    let hint = sd <= 25 ? 'タップの間隔がよく揃っています。'
      : sd <= 45 ? 'おおむね揃っています。体を揺らして拍を感じると、さらに揃います。'
      : sd <= 70 ? '少しばらついています。音を「待って」から叩くのではなく、次の音を予想して叩いてみましょう。'
      : 'ばらつきが大きめです。テンポ70で、足でも拍を取りながら試してみましょう。';
    if (mean <= -50) hint += '全体に早め（走り気味）です。';
    else if (mean >= 50) hint += '全体に遅め（遅れ気味）です。';
    pushLog('rhythmLog', { at: today(), sd: sd, mean: mean, hit: q.hit, bpm: usedBpm });
    out({
      label: '04 ・ RHYTHM',
      head: '<span>ばらつき</span><b>±' + sd + '</b><small>MS</small>',
      rate: rate, warn: sd > 45,
      rows: [
        { k: 'タップできた数', v: q.hit + ' / ' + BEATS },
        { k: 'ジャスト（±' + TR.GOOD_MS + 'ミリ秒以内）', v: q.good + '回', ok: q.good >= q.hit * 0.75 },
        { k: '平均のずれ', v: Math.abs(mean) < 5 ? 'ほぼ 0' : Math.abs(mean) + 'ms ' + (mean < 0 ? '早い' : '遅い') }
      ],
      plot: function (s) { drawGauge(s.c, s.w, s.h / 2 - 8, q.offs.map(function (o) { return { off: o }; }), false); },
      hint: hint,
      fine: '「ばらつき」は正確に測れます。「平均のずれ」は、端末が音を出すまでの遅れのため、数十ミリ秒ずれることがあります。',
      again: again
    });
  }
  Array.prototype.forEach.call($('rhythmSeg').children, function (b) {
    b.addEventListener('click', function () {
      bpm = +b.getAttribute('data-bpm');
      Array.prototype.forEach.call($('rhythmSeg').children, function (x) { x.classList.toggle('is-on', x === b); });
    });
  });
  $('btnRhythm').addEventListener('click', function () { rhythmOpen(); });
  $('btnRhythmGo').addEventListener('click', async function () { if (await A.startOut()) rhythmGo(); });
  $('btnRhythmEnd').addEventListener('click', function () { RH = null; A.show('home'); });

  window.addEventListener('resize', function () {
    const s = A.screen();
    if (s === 'steady') stS.fit(); else if (s === 'rhythm') { rhS.fit(); rhythmDraw(); } else if (s === 'out' && outPlot) { outS.fit(); outPlot(outS.begin()); }
  });
  document.addEventListener('visibilitychange', function () { if (document.hidden && (ST || (RH && RH.phase === 'run')) && !A.sim) { ST = null; RH = null; A.show('home'); } });

  if (A.sim.indexOf('steady') === 0) steadyStart();
  if (A.sim.indexOf('rhythm') === 0) { rhythmOpen(); if (!/ready/.test(location.hash)) rhythmGo(); }
})();
