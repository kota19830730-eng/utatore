/* うたトレ v0.1：お手本と 同じ 高さの 声を 出す れんしゅう
   ながれ：はじめる → じゅんび（らくな 声の 高さを はかる）→ 5つの 音を 合わせる → けっか
   きまり：ばつなし（とばしても よい）・声は 端末の 外に 送らない・オクターブ ちがいは 同じ 音と みなす
   テスト用：#sim=hold:-2（いつも 2半音 ひくい 声）／#sim=follow（ひくい 声から 合わせて いく）／#sim=osc:220（本物の 音の 道を 通す） */
(function () {
  'use strict';
  const P = window.UTPitch;
  const $ = function (id) { return document.getElementById(id); };
  const KEY = 'utatore-v1';
  const VERSION = '0.2';
  const ROUNDS = 5;
  const IN_TOL = 0.5;        // ぴったり＝半音の 半分 いない
  const HOLD_MS = 1000;      // ぴったりを これだけ のばせたら できた
  const RANGE_FRAMES = 45;   // じゅんび：声が とれた コマ数（約 2 秒）
  const CLARITY_MIN = 0.85;
  const OFFSETS = [2, -2, 4, -3, 5, -5, 3, -4];

  const sim = (location.hash.match(/sim=([^&]+)/) || [])[1] || '';
  let store = load();
  let ctx = null, analyser = null, buf = null, micOn = false;
  let screen = 'home';
  let recent = [];            // さいきんの 高さ（ならす）
  let rangeGot = [];
  let S = null;               // 合わせる あそびの 状態
  let muteUntil = 0;          // お手本が 鳴って いる あいだは マイクを 聞かない（スピーカーの 音を ひろう）
  let lastTick = 0;

  function load() { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(store)); } catch (e) {} }
  function now() { return performance.now(); }

  function show(name) {
    screen = name;
    Array.prototype.forEach.call(document.querySelectorAll('.scr'), function (el) { el.hidden = el.id !== 'scr-' + name; });
    if (name === 'match') requestAnimationFrame(sizeLane);
    if (name === 'home') requestAnimationFrame(drawHome);
  }

  /* ---------- 音 ---------- */
  let audioP = null;
  function startAudio() {
    if (micOn && ctx && ctx.state === 'running') return Promise.resolve(true);
    if (!audioP) audioP = initAudio().then(function (ok) { audioP = null; return ok; });
    return audioP;
  }
  async function initAudio() {
    if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') { try { await ctx.resume(); } catch (e) {} }
    if (micOn) return true;
    analyser = ctx.createAnalyser();
    analyser.fftSize = 8192;   // 曲に 合わせる 計算（song.js）が 8192 点を つかう。声の 高さは さいごの 2048 点
    analyser.smoothingTimeConstant = 0;
    buf = new Float32Array(analyser.fftSize);
    // どの ブラウザでも はかる 部品が 動く ように、音量 0 で 出口に つなぐ（マイクの 音は 鳴らさない）
    const mute = ctx.createGain(); mute.gain.value = 0; analyser.connect(mute); mute.connect(ctx.destination);
    if (sim.indexOf('osc:') === 0) {
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = +sim.slice(4) || 220;
      const g = ctx.createGain(); g.gain.value = 0.2;
      o.connect(g); g.connect(analyser); o.start();
      micOn = true; return true;
    }
    if (sim) { micOn = true; return true; }
    try {
      // 声を 加工させない（自動の 音量・雑音けし・エコーけし は 高さの 計算を じゃまする）
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      ctx.createMediaStreamSource(stream).connect(analyser);
      micOn = true;
      return true;
    } catch (e) {
      const el = $('micErr');
      el.textContent = 'マイクが つかえませんでした。ブラウザの「マイクを ゆるす」を えらんで、もう いちど おして ください。';
      el.hidden = false;
      return false;
    }
  }

  // お手本の 音（やわらかい 音・1.2 秒）
  function playRef(midi) {
    const dur = 1.2;
    muteUntil = now() + dur * 1000 + 250;
    if (!ctx) return;
    if (ctx.state !== 'running') { try { ctx.resume(); } catch (e) {} }
    const t = ctx.currentTime;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.32, t + 0.04);
    g.gain.setValueAtTime(0.32, t + dur - 0.25);
    g.gain.linearRampToValueAtTime(0, t + dur);
    g.connect(ctx.destination);
    [[1, 'triangle', 1], [2, 'sine', 0.25]].forEach(function (h) {
      const o = ctx.createOscillator(), hg = ctx.createGain();
      o.type = h[1]; o.frequency.value = P.toHz(midi) * h[0]; hg.gain.value = h[2];
      o.connect(hg); hg.connect(g); o.start(t); o.stop(t + dur + 0.05);
    });
  }

  // いまの 声の 高さ（番号）。声が ない・お手本が 鳴って いる ときは null
  function readPitch() {
    const t = now();
    if (t < muteUntil) { recent = []; return null; }
    let midi = null;
    if (sim && sim.indexOf('osc:') !== 0) midi = simPitch(t);
    else if (analyser) {
      analyser.getFloatTimeDomainData(buf);
      const r = P.detect(buf.subarray(buf.length - 2048), ctx.sampleRate);
      if (r && r.clarity >= CLARITY_MIN) midi = P.toMidi(r.hz);
    }
    if (midi == null) { recent = []; return null; }
    recent.push(midi);
    if (recent.length > 5) recent.shift();
    return P.median(recent);
  }
  function simPitch(t) {
    if (screen === 'range') return 55 + 0.1 * Math.sin(t / 90);   // ソ（196Hz）あたり
    if (!S) return null;
    const wob = 0.12 * Math.sin(t / 110);
    if (sim.indexOf('hold:') === 0) return S.target + (+sim.slice(5) || 0) + wob;
    const e = (t - S.listenAt) / 1000;   // follow：3半音 ひくい ところから 2 秒で 合わせる
    return S.target + Math.min(0, -3 + e * 1.5) + wob;
  }

  /* ---------- じゅんび ---------- */
  function startRange() {
    rangeGot = []; recent = [];
    $('ring').style.setProperty('--p', 0);
    $('ringTxt').textContent = 'まってるよ';
    show('range');
  }
  function tickRange() {
    const m = readPitch();
    if (m != null) rangeGot.push(m);
    const p = Math.min(1, rangeGot.length / RANGE_FRAMES);
    $('ring').style.setProperty('--p', p);
    $('ringTxt').textContent = m != null ? 'そのまま！' : rangeGot.length ? 'つづけて' : 'まってるよ';
    if (p >= 1) {
      // 声の はんいの まん中に 近づける（低すぎ・高すぎの お手本は 出しにくい）
      store.base = Math.max(45, Math.min(74, Math.round(P.median(rangeGot))));
      save();
      startMatch();
    }
  }

  /* ---------- 高さを 合わせる ---------- */
  function startMatch() {
    const offs = OFFSETS.slice().sort(function () { return Math.random() - 0.5; }).slice(0, ROUNDS - 1);
    S = { notes: [store.base].concat(offs.map(function (o) { return store.base + o; })), i: 0, res: [], trail: [] };
    $('dots').innerHTML = '';
    for (let i = 0; i < ROUNDS; i++) $('dots').appendChild(Object.assign(document.createElement('span'), { className: 'dot' }));
    show('match');
    beginRound();
  }
  function beginRound() {
    S.target = S.notes[S.i];
    S.hold = 0; S.done = false; S.d = null; S.trail = [];
    S.startAt = now();
    $('roundTxt').textContent = (S.i + 1) + ' / ' + ROUNDS;
    Array.prototype.forEach.call($('dots').children, function (el, k) {
      el.className = 'dot' + (k < S.i ? (S.res[k].ok ? ' is-ok' : ' is-skip') : k === S.i ? ' is-now' : '');
    });
    say('きいてね', false);
    $('holdFill').style.width = '0';
    playRef(S.target);
    S.listenAt = muteUntil;
  }
  function say(text, ok) { const el = $('say'); if (el.textContent !== text) el.textContent = text; el.classList.toggle('is-ok', !!ok); }
  function tickMatch(dt) {
    if (!S || S.done) { drawLane(); return; }
    const t = now();
    const m = readPitch();
    const d = m == null ? null : P.diff(m, S.target);
    S.d = d;
    S.trail.push({ t: t, d: d });
    while (S.trail.length && t - S.trail[0].t > 4000) S.trail.shift();
    if (t < muteUntil) say('きいてね', false);
    else if (d == null) { say('同じ 高さで「あー」', false); S.hold = Math.max(0, S.hold - dt * 0.5); }
    else if (Math.abs(d) <= IN_TOL) { say('そのまま のばして！', true); S.hold += dt; }
    else {
      S.hold = Math.max(0, S.hold - dt * 0.5);
      const near = Math.abs(d) <= 1.5;
      say(d > 0 ? (near ? 'おしい！ もう すこし ひくく' : '高いよ。ひくく して みよう') : (near ? 'おしい！ もう すこし 高く' : 'ひくいよ。高く して みよう'), false);
    }
    $('holdFill').style.width = Math.min(100, S.hold / HOLD_MS * 100) + '%';
    if (S.hold >= HOLD_MS) finishRound(true);
    drawLane();
  }
  function finishRound(ok) {
    if (!S || S.done) return;
    S.done = true;
    S.res.push({ ok: ok, ms: Math.max(0, now() - S.listenAt) });
    if (ok) { say('ぴったり！', true); $('holdFill').style.width = '100%'; chime(); }
    setTimeout(function () {
      S.i++;
      if (S.i >= ROUNDS) showResult(); else beginRound();
    }, ok ? 1100 : 250);
  }
  function chime() {
    if (!ctx) return;
    muteUntil = Math.max(muteUntil, now() + 600);
    const t = ctx.currentTime;
    [0, 0.12].forEach(function (dl, k) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'sine'; o.frequency.value = k ? 1318.5 : 987.8;
      g.gain.setValueAtTime(0.0001, t + dl); g.gain.linearRampToValueAtTime(0.18, t + dl + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + dl + 0.4);
      o.connect(g); g.connect(ctx.destination); o.start(t + dl); o.stop(t + dl + 0.45);
    });
  }

  /* ---------- けっか ---------- */
  function showResult() {
    const okN = S.res.filter(function (r) { return r.ok; }).length;
    $('resHead').textContent = ROUNDS + 'つの うち ' + okN + 'つ ぴったり！';
    const ul = $('resList'); ul.innerHTML = '';
    S.res.forEach(function (r, i) {
      const li = document.createElement('li');
      if (r.ok) li.className = 'is-ok';
      li.innerHTML = '<span class="mark"></span><span>' + (i + 1) + 'つめの 音</span><span class="sec">' + (r.ok ? (r.ms / 1000).toFixed(1) + ' びょう' : 'とばした') + '</span>';
      ul.appendChild(li);
    });
    const oks = S.res.filter(function (r) { return r.ok; });
    const avg = oks.length ? oks.reduce(function (a, r) { return a + r.ms; }, 0) / oks.length : 0;
    const log = store.log || (store.log = []);
    const prev = log.length ? log[log.length - 1] : null;
    $('resHint').textContent = !oks.length ? 'お手本を なんども きいて、ゆっくり 合わせて みよう。'
      : prev && prev.avg && avg < prev.avg ? '合わせるまで 平均 ' + (avg / 1000).toFixed(1) + ' びょう。まえ（' + (prev.avg / 1000).toFixed(1) + ' びょう）より はやく なったよ！'
      : '合わせるまで 平均 ' + (avg / 1000).toFixed(1) + ' びょう。はやく 合うほど 耳と 声が つながって きた しるし。';
    log.push({ at: new Date().toISOString().slice(0, 10), ok: okN, n: ROUNDS, avg: Math.round(avg) });
    if (log.length > 200) log.shift();
    save();
    S = null;
    show('result');
  }

  /* ---------- 絵：高さの まど ---------- */
  const lane = $('lane');
  let lw = 0, lh = 0, dpr = 1;
  function sizeLane() {
    const r = lane.getBoundingClientRect();
    dpr = Math.min(3, window.devicePixelRatio || 1);
    lw = r.width; lh = r.height;
    lane.width = Math.round(lw * dpr); lane.height = Math.round(lh * dpr);
    drawLane();
  }
  function yOf(d) { return lh / 2 - d * (lh / 2) / 6.5; }
  function drawLane() {
    if (!lw || screen !== 'match') return;
    const c = lane.getContext('2d');
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, lw, lh);
    // 半音ごとの 線
    c.strokeStyle = 'rgba(255,255,255,.10)'; c.lineWidth = 1;
    for (let k = -6; k <= 6; k++) { const y = Math.round(yOf(k)) + 0.5; c.beginPath(); c.moveTo(0, y); c.lineTo(lw, y); c.stroke(); }
    // お手本の 帯（ぴったりの はんい）
    const inNow = S && S.d != null && Math.abs(S.d) <= IN_TOL;
    c.fillStyle = inNow ? 'rgba(34,190,128,.55)' : 'rgba(34,190,128,.28)';
    const bt = yOf(IN_TOL), bb = yOf(-IN_TOL);
    c.fillRect(0, bt, lw, bb - bt);
    c.fillStyle = 'rgba(255,255,255,.85)'; c.font = '800 14px ' + getComputedStyle(document.body).fontFamily;
    c.textAlign = 'right'; c.textBaseline = 'middle';
    c.fillText('お手本', lw - 14, yOf(0));
    if (!S) return;
    // 声の あと（右はしが いま）
    const bx = lw * 0.7, t = now(), pxPerMs = bx / 4000;
    c.strokeStyle = 'rgba(242,118,46,.75)'; c.lineWidth = 5; c.lineCap = 'round'; c.lineJoin = 'round';
    let open = false;
    c.beginPath();
    S.trail.forEach(function (p) {
      if (p.d == null) { open = false; return; }
      const x = bx - (t - p.t) * pxPerMs, y = yOf(p.d);
      if (open) c.lineTo(x, y); else { c.moveTo(x, y); open = true; }
    });
    c.stroke();
    // いまの 声の 玉
    if (S.d != null) {
      const y = yOf(S.d);
      c.fillStyle = inNow ? '#2fd08f' : '#f2762e';
      c.beginPath(); c.arc(bx, y, 15, 0, Math.PI * 2); c.fill();
      c.strokeStyle = '#fff'; c.lineWidth = 3; c.stroke();
      // どっちへ 動かすか の 矢じるし
      if (!inNow) {
        const dir = S.d > 0 ? 1 : -1;   // 高い → 下へ
        c.fillStyle = '#fff';
        c.beginPath(); c.moveTo(bx - 9, y + dir * 24); c.lineTo(bx + 9, y + dir * 24); c.lineTo(bx, y + dir * 36); c.closePath(); c.fill();
      }
    }
  }

  // はじめの 画面の かざり：お手本の 帯に 声の 線が 近づいて いく 絵（動かさない）
  function drawHome() {
    const cv = $('homeWave'), r = cv.getBoundingClientRect();
    if (!r.width) return;
    const k = Math.min(3, window.devicePixelRatio || 1);
    cv.width = r.width * k; cv.height = r.height * k;
    const c = cv.getContext('2d'); c.setTransform(k, 0, 0, k, 0, 0);
    const w = r.width, h = r.height, mid = h * 0.46;
    c.strokeStyle = 'rgba(255,255,255,.10)';
    for (let i = 1; i < 8; i++) { const y = Math.round(h * i / 8) + 0.5; c.beginPath(); c.moveTo(0, y); c.lineTo(w, y); c.stroke(); }
    c.fillStyle = 'rgba(34,190,128,.32)'; c.fillRect(0, mid - h * 0.055, w, h * 0.11);
    c.strokeStyle = '#f2762e'; c.lineWidth = 6; c.lineCap = 'round'; c.lineJoin = 'round';
    c.beginPath();
    for (let i = 0; i <= 60; i++) {
      const u = i / 60, x = w * (0.06 + u * 0.72);
      const y = mid + h * 0.3 * Math.pow(1 - u, 2.2) * Math.cos(u * 9) + h * 0.012 * Math.sin(u * 40);
      if (i) c.lineTo(x, y); else c.moveTo(x, y);
    }
    c.stroke();
    c.fillStyle = '#2fd08f'; c.beginPath(); c.arc(w * 0.78, mid, 15, 0, Math.PI * 2); c.fill();
    c.strokeStyle = '#fff'; c.lineWidth = 3; c.stroke();
  }

  /* ---------- まわす ---------- */
  function tick() {
    const t = now(), dt = Math.min(100, t - (lastTick || t));
    lastTick = t;
    if (screen === 'range') tickRange();
    else if (screen === 'match') tickMatch(dt);
    else if (tickers[screen]) tickers[screen](dt);
    if (sim) document.body.setAttribute('data-ut', screen + ' base=' + (store.base || '') + ' i=' + (S ? S.i : '') + ' d=' + (S && S.d != null ? S.d.toFixed(2) : '') + ' got=' + rangeGot.length + ' sr=' + (ctx ? ctx.sampleRate + ' ' + ctx.state + ' t=' + ctx.currentTime.toFixed(2) : '') + ' now=' + Math.round(now()));   // テスト用
  }
  setInterval(tick, 40);
  window.addEventListener('resize', function () { if (screen === 'match') sizeLane(); else if (screen === 'home') drawHome(); });

  const tickers = {};
  $('btnRangeBack').addEventListener('click', function () { show('home'); });
  $('btnHome1').addEventListener('click', function () { show('home'); });
  $('verTxt').textContent = 'バージョン ' + VERSION;
  $('btnStart').addEventListener('click', async function () {
    if (!(await startAudio())) return;
    if (store.base) startMatch(); else startRange();
  });
  $('btnHear').addEventListener('click', function () { if (S && !S.done) { playRef(S.target); S.hold = 0; } });
  $('btnSkip').addEventListener('click', function () { finishRound(false); });
  $('btnAgain').addEventListener('click', async function () { if (await startAudio()) startMatch(); });
  $('btnRange').addEventListener('click', async function () { if (await startAudio()) startRange(); });

  drawHome();
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(drawHome);
  if (sim) { if (/fresh/.test(location.hash)) { store = {}; } startAudio().then(function () { if (/home/.test(location.hash) || sim.indexOf('song') === 0) return; if (store.base && !/range/.test(location.hash)) startMatch(); else startRange(); }); }
  window.UT = { state: function () { return { screen: screen, S: S, store: store }; } };
  // 曲に 合わせて 歌う（songui.js）が つかう 入口
  window.UTApp = {
    $: $, show: show, startAudio: startAudio, now: now, sim: sim, tickers: tickers,
    screen: function () { return screen; },
    sampleRate: function () { return ctx ? ctx.sampleRate : 48000; },
    frame: function () { if (!analyser) return null; analyser.getFloatTimeDomainData(buf); return buf; },
    store: function () { return store; }, save: save
  };
})();
