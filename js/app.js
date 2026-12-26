/* うたトレ v0.1：お手本と同じ高さの声を出すれんしゅう
   ながれ：はじめる → じゅんび（らくな声の高さをはかる）→ 5つの音を合わせる → けっか
   きまり：ばつなし（とばしてもよい）・声は端末の外に送らない・オクターブちがいは同じ音とみなす
   テスト用：#sim=hold:-2（いつも 2半音ひくい声）／#sim=follow（ひくい声から合わせていく）／#sim=osc:220（本物の音の道を通す） */
(function () {
  'use strict';
  const P = window.UTPitch;
  const $ = function (id) { return document.getElementById(id); };
  const KEY = 'utatore-v1';
  const VERSION = '0.16';
  const ROUNDS = 5;
  const IN_TOL = 0.5;        // ぴったり＝半音の半分いない
  const HOLD_MS = 1000;      // ぴったりをこれだけのばせたらできた
  const RANGE_FRAMES = 45;   // じゅんび：声がとれたコマ数（約 2 秒）
  const CLARITY_MIN = 0.85;
  const OFFSETS = [2, -2, 4, -3, 5, -5, 3, -4];

  const sim = (location.hash.match(/sim=([^&]+)/) || [])[1] || '';
  let store = load();
  let ctx = null, analyser = null, buf = null, micOn = false, inNode = null;
  let screen = 'home';
  let recent = [];            // さいきんの高さ（ならす）
  let rangeGot = [];
  let S = null;               // 合わせるあそびの状態
  let muteUntil = 0;          // お手本が鳴っているあいだはマイクを聞かない（スピーカーの音をひろう）
  let lastTick = 0;

  function load() { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(store)); } catch (e) {} }
  // ほかの画面（Chrome のタブとホーム画面のアプリ）で記録が変わったら読みなおす。
  // 送られてきたガイドバーのリンクは Chrome で開くことがあるので、こちらの古い記録で上書きしないように（v0.13）
  window.addEventListener('storage', function (e) { if (e.key === KEY) store = load(); });
  document.addEventListener('visibilitychange', function () { if (!document.hidden) store = load(); });
  function now() { return performance.now(); }

  function show(name) {
    screen = name;
    Array.prototype.forEach.call(document.querySelectorAll('.scr'), function (el) { el.hidden = el.id !== 'scr-' + name; });
    if (name === 'match') requestAnimationFrame(sizeLane);
    if (name === 'home' && window.UTHome) window.UTHome();
  }

  /* ---------- 音 ---------- */
  let audioP = null;
  function startAudio() {
    if (micOn && ctx && ctx.state === 'running') return Promise.resolve(true);
    if (!audioP) audioP = initAudio().then(function (ok) { audioP = null; return ok; });
    return audioP;
  }
  async function graph() {
    if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') { try { await ctx.resume(); } catch (e) {} }
    if (analyser) return;
    analyser = ctx.createAnalyser();
    analyser.fftSize = 8192;   // 曲に合わせる計算（song.js）が 8192 点をつかう。声の高さはさいごの 2048 点
    analyser.smoothingTimeConstant = 0;
    buf = new Float32Array(analyser.fftSize);
    // どのブラウザでもはかる部品が動くように、音量 0 で出口につなぐ（マイクの音は鳴らさない）
    const mute = ctx.createGain(); mute.gain.value = 0; analyser.connect(mute); mute.connect(ctx.destination);
  }
  /* パソコン：このタブの音（YouTube の動画の音）を、スピーカーとマイクを通さずに直接もらう（v0.13）。
     マイクの代わりに analyser と tap へつなぐ。返すもの：true／'cancel'（やめた）／'noaudio'（音を共有しなかった） */
  let tabStream = null, tabNode = null, micNode = null;
  const canTab = !!(navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia) && !/Android|iPhone|iPad|iPod|Mobile/.test(navigator.userAgent);
  async function startTab() {
    await graph();
    endTab();
    let stream;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 1 }, audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, suppressLocalAudioPlayback: false }, preferCurrentTab: true, selfBrowserSurface: 'include', systemAudio: 'include' });
    } catch (e) { return 'cancel'; }
    const tracks = stream.getAudioTracks();
    if (!tracks.length) { stream.getTracks().forEach(function (t) { t.stop(); }); return 'noaudio'; }
    tabStream = stream;
    tabNode = ctx.createMediaStreamSource(new MediaStream(tracks));
    if (inNode) { try { inNode.disconnect(analyser); } catch (e) {} }
    micNode = inNode;
    tabNode.connect(analyser); inNode = tabNode;
    tracks[0].addEventListener('ended', endTab);     // 「共有を停止」を押された
    return true;
  }
  function endTab() {
    if (!tabStream) return;
    try { tabStream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
    try { tabNode.disconnect(); } catch (e) {}
    inNode = micNode; if (inNode && analyser) { try { inNode.connect(analyser); } catch (e) {} }
    tabStream = null; tabNode = null; micNode = null;
  }
  async function initAudio() {
    await graph();
    if (micOn) return true;
    if (sim.indexOf('osc:') === 0) {
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = +sim.slice(4) || 220;
      const g = ctx.createGain(); g.gain.value = 0.2;
      o.connect(g); g.connect(analyser); o.start(); inNode = g;
      micOn = true; return true;
    }
    if (sim) { micOn = true; return true; }
    try {
      // 声を加工させない（自動の音量・雑音けし・エコーけしは高さの計算をじゃまする）
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      inNode = ctx.createMediaStreamSource(stream);
      inNode.connect(analyser);
      micOn = true;
      return true;
    } catch (e) {
      const el = $('micErr');
      el.textContent = 'マイクが使えませんでした。ブラウザで「マイクを許可」を選んで、もう一度押してください。';
      el.hidden = false;
      return false;
    }
  }

  // お手本の音（やわらかい音・1.2 秒）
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

  // いまの声の高さ（番号）。声がない・お手本が鳴っているときは null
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
    const e = (t - S.listenAt) / 1000;   // follow：3半音ひくいところから 2 秒で合わせる
    return S.target + Math.min(0, -3 + e * 1.5) + wob;
  }

  /* ---------- じゅんび ---------- */
  let rangeThen = null, rangeBack = null;   // 01 メロディから 測るとき（measure）
  function measure(then, back) { startRange(); rangeThen = then; rangeBack = back; $('rangeLbl').textContent = '01 ・ MELODY'; }
  function startRange() {
    rangeThen = rangeBack = null; $('rangeLbl').textContent = '02 ・ PITCH';
    rangeGot = []; recent = [];
    $('ring').style.setProperty('--p', 0);
    $('ringTxt').textContent = '待機中';
    show('range');
  }
  function tickRange() {
    const m = readPitch();
    if (m != null) rangeGot.push(m);
    const p = Math.min(1, rangeGot.length / RANGE_FRAMES);
    $('ring').style.setProperty('--p', p);
    $('ringTxt').textContent = m != null ? 'そのまま' : rangeGot.length ? '続けて' : '待機中';
    if (p >= 1) {
      // 声のはんいのまん中に近づける（低すぎ・高すぎのお手本は出しにくい）
      store.base = Math.max(45, Math.min(74, Math.round(P.median(rangeGot))));
      save();
      if (rangeThen) { const f = rangeThen; rangeThen = rangeBack = null; f(); } else startMatch();
    }
  }

  /* ---------- 高さを合わせる ---------- */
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
    say('手本を聞く', false);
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
    if (t < muteUntil) say('手本を聞く', false);
    else if (d == null) { say('同じ高さで声を出す', false); S.hold = Math.max(0, S.hold - dt * 0.5); }
    else if (Math.abs(d) <= IN_TOL) { say('そのまま伸ばす', true); S.hold += dt; }
    else {
      S.hold = Math.max(0, S.hold - dt * 0.5);
      const near = Math.abs(d) <= 1.5;
      say(d > 0 ? (near ? '惜しい。もう少し低く' : '高い。下げる') : (near ? '惜しい。もう少し高く' : '低い。上げる'), false);
    }
    $('holdFill').style.width = Math.min(100, S.hold / HOLD_MS * 100) + '%';
    if (S.hold >= HOLD_MS) finishRound(true);
    drawLane();
  }
  function finishRound(ok) {
    if (!S || S.done) return;
    S.done = true;
    S.res.push({ ok: ok, ms: Math.max(0, now() - S.listenAt) });
    if (ok) { say('一致', true); $('holdFill').style.width = '100%'; chime(); }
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
    $('resNum').textContent = okN; $('resDen').textContent = '/ ' + ROUNDS + ' 一致';
    const ul = $('resList'); ul.innerHTML = '';
    S.res.forEach(function (r, i) {
      const li = document.createElement('li');
      if (r.ok) li.className = 'is-ok';
      li.innerHTML = '<span class="mark"></span><span>' + (i + 1) + '音目</span><span class="sec">' + (r.ok ? (r.ms / 1000).toFixed(1) + ' 秒' : 'スキップ') + '</span>';
      ul.appendChild(li);
    });
    const oks = S.res.filter(function (r) { return r.ok; });
    const avg = oks.length ? oks.reduce(function (a, r) { return a + r.ms; }, 0) / oks.length : 0;
    const log = store.log || (store.log = []);
    const prev = log.length ? log[log.length - 1] : null;
    $('resHint').textContent = !oks.length ? '手本を繰り返し聞いて、ゆっくり合わせてみましょう。'
      : prev && prev.avg && avg < prev.avg ? '合わせるまで平均 ' + (avg / 1000).toFixed(1) + ' 秒。前回（' + (prev.avg / 1000).toFixed(1) + ' 秒）より早くなりました。'
      : '合わせるまで平均 ' + (avg / 1000).toFixed(1) + ' 秒。早く合うほど、耳と声がつながってきた証拠です。';
    log.push({ at: new Date().toISOString().slice(0, 10), ok: okN, n: ROUNDS, avg: Math.round(avg) });
    if (log.length > 200) log.shift();
    save();
    S = null;
    show('result');
  }

  /* ---------- 絵：高さのまど ---------- */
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
    if (screen !== 'match') return;
    if (!lw || Math.abs(lane.clientWidth - lw) > 1 || Math.abs(lane.clientHeight - lh) > 1) { const r = lane.getBoundingClientRect(); if (!r.width) return; dpr = Math.min(3, window.devicePixelRatio || 1); lw = r.width; lh = r.height; lane.width = Math.round(lw * dpr); lane.height = Math.round(lh * dpr); }
    const c = lane.getContext('2d');
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, lw, lh);
    // 半音ごとの線
    c.strokeStyle = 'rgba(244,244,240,.09)'; c.lineWidth = 1;
    for (let k = -6; k <= 6; k++) { const y = Math.round(yOf(k)) + 0.5; c.beginPath(); c.moveTo(0, y); c.lineTo(lw, y); c.stroke(); }
    // お手本の帯（ぴったりのはんい）
    const inNow = S && S.d != null && Math.abs(S.d) <= IN_TOL;
    c.fillStyle = inNow ? 'rgba(228,255,60,.34)' : 'rgba(228,255,60,.13)';
    const bt = yOf(IN_TOL), bb = yOf(-IN_TOL);
    c.fillRect(0, bt, lw, bb - bt);
    c.fillStyle = 'rgba(244,244,240,.6)'; c.font = '700 12px ' + getComputedStyle(document.body).fontFamily;
    c.textAlign = 'right'; c.textBaseline = 'middle';
    c.fillText('手本', lw - 14, yOf(0));
    if (!S) return;
    // 声のあと（右はしがいま）
    const bx = lw * 0.7, t = now(), pxPerMs = bx / 4000;
    c.strokeStyle = '#8a8a84'; c.lineWidth = 5; c.lineCap = 'round'; c.lineJoin = 'round';
    let open = false;
    c.beginPath();
    S.trail.forEach(function (p) {
      if (p.d == null) { open = false; return; }
      const x = bx - (t - p.t) * pxPerMs, y = yOf(p.d);
      if (open) c.lineTo(x, y); else { c.moveTo(x, y); open = true; }
    });
    c.stroke();
    // いまの声の玉
    if (S.d != null) {
      const y = yOf(S.d);
      c.fillStyle = inNow ? '#e4ff3c' : '#f4f4f0';
      
      c.beginPath(); c.arc(bx, y, 10, 0, Math.PI * 2); c.fill();
      c.shadowBlur = 0;
      // どっちへ動かすかの矢じるし
      if (!inNow) {
        const dir = S.d > 0 ? 1 : -1;   // 高い → 下へ
        c.fillStyle = '#f4f4f0';
        c.beginPath(); c.moveTo(bx - 7, y + dir * 18); c.lineTo(bx + 7, y + dir * 18); c.lineTo(bx, y + dir * 28); c.closePath(); c.fill();
      }
    }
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
  // テスト用（#…&snap）：headless Chrome の 画面写真は canvas が 写らない ことが ある → 絵を 親の 背景にも うつす
  if (sim && /snap/.test(location.hash)) setInterval(function () {
    Array.prototype.forEach.call(document.querySelectorAll('.scr:not([hidden]) canvas'), function (cv) {
      try { cv.parentNode.style.background = '#0c0c0c url(' + cv.toDataURL() + ') 0 0 / 100% 100% no-repeat'; } catch (e) {}
    });
  }, 400);
  window.addEventListener('resize', function () { if (screen === 'match') sizeLane(); });

  const tickers = {};
  $('btnRangeBack').addEventListener('click', function () { const b = rangeBack; rangeThen = rangeBack = null; if (b) b(); else show('home'); });
  $('btnHome1').addEventListener('click', function () { show('home'); });
  $('verTxt').textContent = 'v' + VERSION;
  $('btnStart').addEventListener('click', async function () {
    if (!(await startAudio())) return;
    if (store.base) startMatch(); else startRange();
  });
  $('btnHear').addEventListener('click', function () { if (S && !S.done) { playRef(S.target); S.hold = 0; } });
  $('btnSkip').addEventListener('click', function () { finishRound(false); });
  $('btnAgain').addEventListener('click', async function () { if (await startAudio()) startMatch(); });
  $('btnRange').addEventListener('click', async function () { if (await startAudio()) startRange(); });

  if (sim) { if (/fresh/.test(location.hash)) { store = {}; } startAudio().then(function () { if (/home/.test(location.hash) || /^(song|steady|rhythm|melo)/.test(sim)) return; if (store.base && !/range/.test(location.hash)) startMatch(); else startRange(); }); }
  window.UT = { state: function () { return { screen: screen, S: S, store: store }; } };
  // 曲に合わせて歌う（songui.js）がつかう入口
  window.UTApp = {
    $: $, show: show, startAudio: startAudio, now: now, sim: sim, tickers: tickers,
    screen: function () { return screen; },
    sampleRate: function () { return ctx ? ctx.sampleRate : 48000; },
    frame: function () { if (!analyser) return null; analyser.getFloatTimeDomainData(buf); return buf; },
    // マイクの音を とぎれなく受けとる（AI 用）。fn(Float32Array, sampleRate)。返すもの＝止める関数
    tap: function (fn) {
      if (!ctx || !inNode || !ctx.createScriptProcessor) return null;
      const sp = ctx.createScriptProcessor(4096, 1, 1), mute = ctx.createGain(), from = inNode;
      mute.gain.value = 0;
      sp.onaudioprocess = function (e) { fn(new Float32Array(e.inputBuffer.getChannelData(0)), ctx.sampleRate); };
      from.connect(sp); sp.connect(mute); mute.connect(ctx.destination);
      return function () { try { from.disconnect(sp); } catch (e) {} try { sp.disconnect(); mute.disconnect(); } catch (e) {} sp.onaudioprocess = null; };
    },
    store: function () { return store; }, save: save, measure: measure,
    sink: function () { return analyser; },   // 調べ用（にせの声を 本物の音の道へ）
    startTab: startTab, endTab: endTab, canTab: canTab,
    ctx: function () { return ctx; }, chime: chime,
    // 音を 出す だけ（マイクは つかわない）：リズムの れんしゅう
    startOut: async function () { if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)(); if (ctx.state !== 'running') { try { await ctx.resume(); } catch (e) {} } return true; },
    // いまの 声の 高さ（ならさない 生の 値）。声が ない ときは null
    pitch: function () {
      if (!analyser || now() < muteUntil) return null;
      analyser.getFloatTimeDomainData(buf);
      const r = P.detect(buf.subarray(buf.length - 2048), ctx.sampleRate);
      return r && r.clarity >= CLARITY_MIN ? P.toMidi(r.hz) : null;
    }
  };
})();
