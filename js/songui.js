/* うたトレ：01 曲で歌う の画面（計算は song.js・melody.js）。
   曲は「別の機器」か「YouTube の動画（この画面の中で流す）」。YouTube の音の中身はのぞけないので、どちらもマイクで聞く。
   判定は2通り：
     ・ガイドなし＝曲のキー（音階）の音に ±35 セントで乗っているか（song.js）
     ・ガイドあり＝その曲を1回「聞かせて」作ったバー（melody.js）に ±50 セントで合っているか。オクターブちがいは同じ音。
   ガイドは YouTube の動画だけ（動画の時間でバーを合わせる）。端末の中（store.guides）に保存し、外には送らない。
   動画が止まっているあいだは数えない。
   テスト用：#sim=song:ok／off／res／src／ytpick／yt／guide／guideres／learn／learnres（にせの声で画面を出す） */
(function () {
  'use strict';
  const A = window.UTApp, $ = A.$, SG = window.UTSong, Y = window.UTYt, ME = window.UTMelody, AI = window.UTAi;
  const SIM = A.sim.indexOf('song') === 0, MODE = SIM ? A.sim.slice(5) : '';
  const PICKS = 6;           // 履歴に出す数
  const SH = window.UTShare;
  const PC = SIM ? /pc/.test(location.hash) : !!A.canTab;   // パソコン（タブの音を直接もらえる）。見本は &pc
  const SEG_MS = 10000;      // 結果のグラフ：10 秒ごと
  const MIN_SUNG_MS = 5000;  // これより声が少ないときは結果を出さない
  const G_TOL = 0.5;         // ガイドに合っている＝半音の半分以内
  const G_TIME = 0.12;       // バーの前後 0.12 秒は許す
  const G_MAX = 20;          // 保存するガイドの数
  const Yc = '#e4ff3c', Wc = '#f4f4f0', OFF = '#8a8a84', BAR = '#3b3b37';
  let src = null;            // null＝別の機器／{ id, t, title }＝YouTube
  let player = null, ytState = -1, apiP = null;
  let eng = null, T = null, lock = null;
  const clk = { base: 0, at: 0, last: -1 };
  const cv = $('songLane');
  let lw = 0, lh = 0, dpr = 1;

  function guideOf(id) {
    if (SIM) return MODE === 'guide' || MODE === 'guideres' ? fakeGuide(60) : null;
    const g = (A.store().guides || {})[id];
    if (!(g && g.n && g.n.length)) return null;
    const notes = ME.unpack(g.n);
    return g.v >= ME.VER ? notes : ME.simplify(notes);   // 前の版で作ったガイドは、読むときに まとめ直す
  }
  function hasGuide(id) { return !!((A.store().guides || {})[id]); }

  // v＝動画（なければ別の機器）。learn＝歌わずに曲を聞かせてガイドを作る
  function start(v, learn, tab) {
    src = v || null;
    if (!tab) A.endTab();
    eng = new SG.Engine(A.sampleRate());
    T = { at: A.now(), sung: 0, ok: 0, sharp: 0, flat: 0, out: 0, segs: [], trail: [], center: null, last: null, keyAt: 0, yt: !!src,
      learn: !!learn, L: learn ? new ME.Learner(A.sampleRate()) : null, built: [], builtAt: 0, live: null,
      guide: src && !learn ? guideOf(src.id) : null, gk: 0, gkVote: 0, gkN: 0, gc: null, hits: [], ps: 0, tab: !!tab };
    clk.last = -1;
    // AI が入っていれば、聞かせる回のマイクの音を とぎれなく AI にも渡す（今のやり方も いっしょに動かして、だめなときの代わりにする）
    if (learn && src && !SIM && AI && AI.status() === 'ready') {
      const my = T;
      try {
        my.ai = new AI.Session();
        my.tapStop = A.tap(function (blk, sr) { if (T !== my || ytState !== 1) return; my.ai.push(blk, sr, vsec(A.now())); });
        if (!my.tapStop) my.ai = null;
      } catch (e) { my.ai = null; }
    }
    $('songPct').textContent = '--';
    $('songUnit').textContent = learn ? '% 記録' : '% 一致';
    $('songNum').classList.remove('is-ok');
    setState(src ? '動画を読み込み中' : 'キーを判定中');
    say(tab ? '動画の音を直接聞いています' : learn ? '歌わずに、曲を聞かせる' : src ? '動画が始まったら歌う' : '曲を流して歌う', '');
    $('ytBox').hidden = !src;
    $('scr-song').classList.toggle('has-yt', !!src);
    A.show('song');
    if (src) mount();
    requestAnimationFrame(size);
    try { if (navigator.wakeLock) navigator.wakeLock.request('screen').then(function (l) { lock = l; }).catch(function () {}); } catch (e) {}
  }
  function stop() { try { if (lock) lock.release(); } catch (e) {} lock = null; if (T && T.tapStop) { T.tapStop(); T.tapStop = null; } A.endTab(); }
  function setState(t) { const el = $('songState'); if (el.textContent !== t) el.textContent = t; }
  function say(t, cls) { const el = $('songSay'); if (el.textContent !== t) el.textContent = t; el.className = 'say' + (cls ? ' ' + cls : ''); }

  /* ---------- YouTube ---------- */
  function loadApi() {
    if (window.YT && window.YT.Player) return Promise.resolve();
    if (!apiP) apiP = new Promise(function (res, rej) {
      const tag = document.createElement('script');
      const fail = function () { apiP = null; try { tag.remove(); } catch (e) {} rej(); };
      const timer = setTimeout(fail, 12000);
      window.onYouTubeIframeAPIReady = function () { clearTimeout(timer); res(); };
      tag.src = 'https://www.youtube.com/iframe_api';
      tag.onerror = function () { clearTimeout(timer); fail(); };
      document.head.appendChild(tag);
    });
    return apiP;
  }
  function mount() {
    const box = $('ytBox'), my = T;
    box.innerHTML = '';
    player = null; ytState = -1;
    if (SIM) { box.innerHTML = '<div class="yt__sim">YouTube</div>'; ytState = 1; return; }
    const holder = document.createElement('div');
    box.appendChild(holder);
    loadApi().then(function () {
      if (T !== my) return;
      const vars = { playsinline: 1, rel: 0, autoplay: 1 };
      if (src.t && !my.learn) vars.start = src.t;
      if (/^https?:$/.test(location.protocol)) vars.origin = location.origin;
      player = new window.YT.Player(holder, {
        host: 'https://www.youtube-nocookie.com', videoId: src.id, width: '100%', height: '100%', playerVars: vars,
        events: {
          onReady: function () { try { player.playVideo(); } catch (e) {} },
          onStateChange: function (e) {
            if (T !== my) return;
            ytState = e.data;
            if (e.data === 1) { try { const d = player.getVideoData(); if (d && d.title) src.title = String(d.title).slice(0, 80); } catch (er) {} }
            if (e.data === 0) finish();
          },
          onError: function (e) { if (T === my) fail(e.data); }
        }
      });
    }, function () { if (T === my) fail('net'); });
  }
  function unmount() {
    try { if (player && player.destroy) player.destroy(); } catch (e) {}
    player = null; ytState = -1;
    $('ytBox').innerHTML = ''; $('ytBox').hidden = true;
  }
  function fail(code) {
    stop(); unmount(); T = null;
    openYt(code === 'net' ? 'YouTubeに接続できませんでした。電波を確認して、もう一度押してください。'
      : code === 100 || code === 101 || code === 150 ? 'この動画はここでは再生できません（外部での再生が禁止されているか、非公開の動画です）。別の動画を試してください。'
      : 'この動画は再生できませんでした。別の動画を試してください。');
  }
  // いま動画の何秒めか。YouTube の時間は 0.25 秒ほどのきざみでしか届かないので、あいだは時計で進める
  function vsec(t) {
    if (!T.yt || SIM) return (t - T.at) / 1000;
    let s = null;
    try { s = player && player.getCurrentTime ? player.getCurrentTime() : null; } catch (e) {}
    if (!(typeof s === 'number' && isFinite(s) && s >= 0)) return (t - T.at) / 1000;
    const est = clk.base + (t - clk.at) / 1000;
    if (clk.last < 0 || ytState !== 1) { clk.base = s; clk.at = t; }                // はじめ・止まっているとき
    else if (s !== clk.last) {                                                       // 新しい時間が届いた
      const err = s - est;
      if (Math.abs(err) > 0.35) { clk.base = s; clk.at = t; }                        // とばした
      else { clk.base = est + err * 0.3; clk.at = t; }                               // 少しずつ合わせる
    }
    clk.last = s;
    return clk.base + (t - clk.at) / 1000;
  }
  function picks() { const l = A.store().ytList; return SIM && MODE === 'ytpick' ? [{ id: 'aaaaaaaaaa1', title: 'カラオケ 練習用の曲 その1（ガイドメロディなし）', rate: 72, g: 1 }, { id: 'aaaaaaaaaa2', title: 'カラオケ 練習用の曲 その2', rate: 58 }, { id: 'aaaaaaaaaa3', title: 'ピアノ伴奏 スローテンポ', rate: null }] : (l || []); }
  let simGone = {};
  // 履歴から消す（v0.10）：曲名と、その曲のガイドバーを端末から消す
  function forget(id) {
    if (SIM) { simGone[id] = 1; return; }
    const st = A.store();
    st.ytList = (st.ytList || []).filter(function (p) { return p.id !== id; });
    if (st.guides) delete st.guides[id];
    A.save();
  }
  function delBtn(p) {
    const d = document.createElement('button'); d.type = 'button'; d.className = 'pdel'; d.textContent = '削除';
    d.setAttribute('aria-label', (p.title || 'YouTubeの動画') + 'を削除');
    let tm = 0;
    d.addEventListener('click', function () {
      if (!d.classList.contains('is-armed')) {          // 1回目：確かめる（2回目で消える・3秒で元にもどる）
        d.classList.add('is-armed'); d.textContent = 'もう一度';
        tm = setTimeout(function () { d.classList.remove('is-armed'); d.textContent = '削除'; }, 3000);
        return;
      }
      clearTimeout(tm); forget(p.id); renderPicks();
    });
    return d;
  }
  function openYt(err, note) {
    renderPicks();
    const e = $('ytErr'); e.textContent = err || ''; e.hidden = !err;
    const nt = $('ytNote'); nt.textContent = note || ''; nt.hidden = !note;
    // パソコンでは、ガイドバーは動画の音を直接聞いて作る
    $('btnYtLearn').textContent = PC ? 'ガイドバーを作る（動画の音を直接聞く）' : 'ガイドバーを作る（1回聞かせる）';
    $('ytHint').textContent = PC ? 'YouTubeの「共有」→「コピー」でリンクをコピーできます。パソコンでは、動画の音をスピーカーを通さず直接聞いてガイドバーを作り、できたガイドバーをスマホへ送れます。歌手の声が入った動画が向いています。'
      : 'YouTubeの「共有」→「コピー」でリンクをコピーできます。イヤホンは使わず、スピーカーで流してください。ガイドバーを作るなら、歌手の声が入った動画が向いています。';
    aiBox();
    if (AI && AI.status() === 'ready' && !SIM) AI.verify().then(function (ok) { if (!ok) aiBox(); });
    A.show('yt');
  }
  function renderPicks() {
    const list = picks().filter(function (p) { return !simGone[p.id]; }).slice(0, PICKS), box = $('ytPicks');
    box.innerHTML = '';
    list.forEach(function (p) {
      const row = document.createElement('div'); row.className = 'prow';
      const b = document.createElement('button'); b.type = 'button'; b.className = 'pick';
      const name = document.createElement('span'); name.textContent = p.title || 'YouTubeの動画';
      b.appendChild(name);
      if (p.g || (!SIM && hasGuide(p.id))) { const tag = document.createElement('i'); tag.textContent = 'GUIDE'; b.appendChild(tag); }
      const r = document.createElement('b'); r.textContent = p.rate == null ? '–' : p.rate + '%';
      b.appendChild(r);
      b.addEventListener('click', function () { go({ id: p.id, t: 0, title: p.title || '' }); });
      row.appendChild(b);
      // パソコン：ガイドのある曲は、あとからでもスマホへ送れる
      if (PC && SH && (p.g || (!SIM && hasGuide(p.id)))) {
        const sd = document.createElement('button'); sd.type = 'button'; sd.className = 'pdel'; sd.textContent = '送る';
        sd.setAttribute('aria-label', (p.title || 'YouTubeの動画') + 'のガイドバーをスマホへ送る');
        sd.addEventListener('click', function () {
          const st = SIM ? null : (A.store().guides || {})[p.id];
          openSend(st ? { id: p.id, title: p.title || '', ai: !!st.ai, tune: st.tune || 0, cov: st.cov || 0, notes: ME.unpack(st.n) } : { id: p.id, title: p.title || '', ai: true, tune: 0, cov: 62, notes: fakeGuide(200) });
        });
        row.appendChild(sd);
      }
      row.appendChild(delBtn(p));
      box.appendChild(row);
    });
    $('ytPicksBox').hidden = !list.length;
  }
  async function go(v, learn) {
    // パソコンでガイドバーを作るとき：このタブの音を直接もらう（マイクは使わない・v0.13）
    if (learn && PC) {
      const r = await A.startTab();
      if (r === true) { start(v, true, true); return; }
      $('ytUrl').value = 'https://youtu.be/' + v.id;
      openYt(r === 'noaudio' ? '音が共有されませんでした。もう一度押して、出てくる窓で「タブの音声も共有する」をオンにしてから「共有」を押してください。'
        : '共有がキャンセルされました。もう一度押して、出てくる窓で「共有」（または「許可」）を押してください。動画の音をアプリが直接聞くために使います。画面や音はどこにも送りません。');
      return;
    }
    if (await A.startAudio()) start(v, learn); else A.show('home');
  }
  function remember(rate) {
    const st = A.store(), l = (st.ytList || []).filter(function (p) { return p.id !== src.id; });
    const old = (st.ytList || []).filter(function (p) { return p.id === src.id; })[0];
    l.unshift({ id: src.id, title: src.title || (old && old.title) || '', rate: rate == null ? (old ? old.rate : null) : rate, at: new Date().toISOString().slice(0, 10) });
    st.ytList = l.slice(0, 30);
    A.save();
  }
  function saveGuide(g) {
    const st = A.store(), gs = st.guides || (st.guides = {});
    gs[src.id] = { v: ME.VER, ai: g.ai ? 1 : 0, n: ME.pack(g), tune: Math.round(g.tune), cov: Math.round(g.cov * 100), at: Date.now() };
    const ids = Object.keys(gs);
    if (ids.length > G_MAX) { ids.sort(function (a, b) { return gs[a].at - gs[b].at; }); ids.slice(0, ids.length - G_MAX).forEach(function (id) { delete gs[id]; }); }
    A.save();
  }

  /* ---------- テスト用のにせの声・にせのガイド ---------- */
  const MEL = [60, 62, 64, 65, 67, 65, 64, 62];
  function fake(t) {
    const e = (t - T.at) / 1000;
    const note = MEL[Math.floor(e / 0.5) % MEL.length];
    const off = MODE !== 'ok';
    const offKey = off && Math.floor(e / 3) % 3 === 1;
    const wob = 0.12 * Math.sin(e * 30);
    const midi = note + wob + (offKey ? 1 : 0) + (off && !offKey && Math.floor(e / 3) % 3 === 2 ? 0.45 : 0);
    const voiced = (e % 4) > 0.5 && e > 1;
    const near = Math.round(midi), inScale = [1, 0, 1, 0, 1, 1, 0, 1, 0, 1, 0, 1][near % 12] === 1;
    const cents = (midi - near) * 100;
    return { voiced: voiced, midi: voiced ? midi : null, cents: cents, inScale: inScale, ok: voiced && Math.abs(cents) <= SG.OK_CENTS && inScale, keyKnown: e > 2, tune: 0 };
  }
  function fakeGuide(sec) {
    const out = [];
    for (let i = 0; i * 0.5 < sec; i++) { if (i % 8 === 0 && i % 16) continue; const long = i % 8 === 6; out.push({ t0: i * 0.5 + 0.03, t1: i * 0.5 + (long ? 0.95 : 0.47), m: MEL[i % MEL.length] }); if (long) i++; }
    return out;
  }

  A.tickers.song = function (dt) {
    if (!T) return;
    const t = A.now();
    if (T.learn) { tickLearn(t); return; }
    let r;
    if (SIM) r = fake(t);
    else {
      if (T.yt) {
        // 動画が流れているあいだだけ数える（止まっている・読み込み中・広告の前は数えない）
        if (ytState !== 1) { vsec(t); setState(ytState === 2 ? '一時停止中' : ytState === 3 ? '読み込み中' : player ? '動画をタップして再生' : '動画を読み込み中'); draw(); return; }
        setState(T.guide ? 'ガイドバー' : T.keyAt ? 'キー判定済み' : 'キーを判定中');
      }
      const b = A.frame(); if (!b) return; r = eng.push(b, dt);
    }
    const ps = vsec(t);
    T.ps = ps;
    // ガイドがあるとき：その時こくのバーとくらべる
    if (T.guide) {
      let g = null, d = null;
      if (r.voiced) ME.at(T.guide, ps, G_TIME).forEach(function (n) { const dd = ME.diff(r.midi, n.m); if (d == null || Math.abs(dd) < Math.abs(d)) { d = dd; g = n; } });
      r.g = g; r.gd = d; r.ok = !!g && Math.abs(d) <= G_TOL;
      if (g) {
        // 画面のバーを 声のオクターブに 合わせる（同じ ずれが 5コマ つづいたら 動かす）
        const k = Math.round((r.midi - g.m) / 12);
        if (k === T.gkVote) T.gkN++; else { T.gkVote = k; T.gkN = 1; }
        if (T.gkN >= 5) T.gk = k;
        if (r.ok) { const h = T.hits[T.hits.length - 1]; if (h && ps - h.t1 < 0.15) h.t1 = ps; else T.hits.push({ t0: ps - dt / 1000, t1: ps }); }
      }
      while (T.hits.length && T.hits[0].t1 < ps - 6) T.hits.shift();
      if (SIM) setState('ガイドバー');
    }
    T.last = r;
    $('songNum').classList.toggle('is-ok', !!r.ok);
    if (!T.guide && r.keyKnown && !T.keyAt) { T.keyAt = t; setState('キー判定済み'); }
    T.trail.push({ t: t, s: ps, m: r.voiced ? r.midi : null, ok: r.ok });
    while (T.trail.length && t - T.trail[0].t > 6000) T.trail.shift();
    if (r.voiced) {
      T.center = T.center == null ? r.midi : T.center + (r.midi - T.center) * Math.min(1, dt / 1500);
      if (T.guide && !r.g) { T.out += dt; say('ガイドのない部分', ''); }
      else {
        T.sung += dt;
        const si = Math.min(2160, Math.floor(ps * 1000 / SEG_MS));
        while (T.segs.length <= si) T.segs.push({ sung: 0, ok: 0 });
        T.segs[si].sung += dt;
        if (r.ok) { T.ok += dt; T.segs[si].ok += dt; }
        else if (T.guide) { if (r.gd > 0) T.sharp += dt; else T.flat += dt; }
        else if (!r.inScale) T.out += dt;
        else if (r.cents > 0) T.sharp += dt;
        else T.flat += dt;
        if (r.ok) say('合っている', 'is-ok');
        else if (T.guide) say(r.gd > 0 ? (r.gd > 1.5 ? '高い。下げる' : '少し高い') : (r.gd < -1.5 ? '低い。上げる' : '少し低い'), '');
        else if (!r.inScale) say(r.cents > 0 ? '半音ずれ。少し低く' : '半音ずれ。少し高く', '');
        else say(r.cents > 0 ? '少し高い' : '少し低い', '');
      }
    } else if (T.sung + T.out < 500) say(T.guide ? 'バーに合わせて歌う' : T.yt ? '動画が始まったら歌う' : '曲を流して歌う', '');
    if (T.sung > 1500) $('songPct').textContent = Math.round(T.ok / T.sung * 100);
    draw();
  };

  // 聞かせる回：歌わずに曲を流し、メロディをためる
  function tickLearn(t) {
    let ps;
    if (SIM) { ps = (t - T.at) / 1000; T.built = fakeGuide(ps); T.live = ps % 4 > 0.5 ? MEL[Math.floor(ps / 0.5) % MEL.length] : null; }
    else {
      if (ytState !== 1) { vsec(t); setState(ytState === 2 ? '一時停止中' : ytState === 3 ? '読み込み中' : player ? '動画をタップして再生' : '動画を読み込み中'); draw(); return; }
      ps = vsec(t);
      if (ps + 1 < T.ps) { T.L = new ME.Learner(A.sampleRate()); T.built = []; }   // 前にもどした → はじめから
      const b = A.frame(); if (!b) return;
      T.live = T.L.push(b, ps);
      if (t - T.builtAt > 1200) { T.built = T.L.build().notes; T.builtAt = t; }
    }
    T.ps = ps;
    setState((T.ai ? 'メロディを記録中・AI' : 'メロディを記録中') + (T.tab ? '・直接' : ''));
    let dur = SIM ? 60 : 0;
    try { if (!SIM && player.getDuration) dur = player.getDuration() || 0; } catch (e) {}
    $('songPct').textContent = dur > 0 ? Math.min(100, Math.round(ps / dur * 100)) : '--';
    say(T.built.length ? '歌わずに、最後まで聞かせる' : '歌わずに、曲を聞かせる', '');
    draw();
  }

  /* ---------- 絵 ---------- */
  function size() {
    const r = cv.getBoundingClientRect();
    dpr = Math.min(3, window.devicePixelRatio || 1);
    lw = r.width; lh = r.height;
    cv.width = Math.round(lw * dpr); cv.height = Math.round(lh * dpr);
    draw();
  }
  function median(a) { const s = a.slice().sort(function (x, y) { return x - y; }); return s[Math.floor(s.length / 2)]; }
  function draw() {
    if (!T || A.screen() !== 'song') return;
    if (!lw || Math.abs(cv.clientWidth - lw) > 1 || Math.abs(cv.clientHeight - lh) > 1) { const r0 = cv.getBoundingClientRect(); if (!r0.width) return; dpr = Math.min(3, window.devicePixelRatio || 1); lw = r0.width; lh = r0.height; cv.width = Math.round(lw * dpr); cv.height = Math.round(lh * dpr); }
    const c = cv.getContext('2d');
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, lw, lh);
    if (T.learn || T.guide) drawBars(c); else drawKey(c);
  }
  // ガイドなし：曲のキーの音の段と、声のあと
  function drawKey(c) {
    const center = T.center == null ? 60 : T.center, span = 8;   // 上下 8 半音
    const row = lh / (span * 2 + 1);
    const yOf = function (m) { return lh / 2 - (m - center) * row; };
    const scale = SIM ? (T.last && T.last.keyKnown ? [1, 0, 1, 0, 1, 1, 0, 1, 0, 1, 0, 1] : null) : eng.scale();
    const lo = Math.floor(center - span - 1), hi = Math.ceil(center + span + 1);
    c.font = '700 11px ' + getComputedStyle(document.body).fontFamily;
    c.textBaseline = 'middle'; c.textAlign = 'left';
    for (let n = lo; n <= hi; n++) {
      const y = yOf(n), pc = ((n % 12) + 12) % 12;
      const on = !scale || scale[pc];
      if (on) {
        c.fillStyle = scale ? 'rgba(244,244,240,.09)' : 'rgba(244,244,240,.04)';
        c.fillRect(0, y - row * 0.35, lw, row * 0.7);
        if (scale) { c.fillStyle = '#6e6e69'; c.fillText(SG.NAMES[pc], 22, y); }
      }
    }
    const bx = lw * 0.72, t = A.now(), pxPerMs = bx / 6000;
    c.lineWidth = 5; c.lineCap = 'round'; c.lineJoin = 'round';
    let prev = null;
    T.trail.forEach(function (p) {
      if (p.m == null) { prev = null; return; }
      const x = bx - (t - p.t) * pxPerMs, y = yOf(p.m);
      if (prev && Math.abs(p.m - prev.m) < 1.5) {
        c.strokeStyle = p.ok ? Yc : OFF;
        c.beginPath(); c.moveTo(prev.x, prev.y); c.lineTo(x, y); c.stroke();
      } else {
        c.fillStyle = p.ok ? Yc : OFF;
        c.beginPath(); c.arc(x, y, 2.5, 0, Math.PI * 2); c.fill();
      }
      prev = { x: x, y: y, m: p.m };
    });
    const r = T.last;
    if (r && r.voiced) {
      c.fillStyle = r.ok ? Yc : Wc;
      c.beginPath(); c.arc(bx, yOf(r.midi), 10, 0, Math.PI * 2); c.fill();
    }
  }
  // ガイドあり／聞かせる回：バーが右から流れてくる。たての線が「いま」
  function drawBars(c) {
    const learn = T.learn, notes = learn ? T.built : T.guide, ps = T.ps;
    const nowX = lw * (learn ? 0.78 : 0.3), pps = lw / (learn ? 7 : 5.5);        // 1秒あたりの px
    const tL = ps - nowX / pps, tR = ps + (lw - nowX) / pps;
    const shift = learn ? 0 : 12 * T.gk;
    // たての位置：見えているバーのまん中へ ゆっくり寄せる
    const vis = [];
    for (let i = 0; i < notes.length; i++) { const n = notes[i]; if (n.t1 < tL - 1) continue; if (n.t0 > tR + 1) break; vis.push(n.m + shift); }
    if (vis.length) { const target = median(vis); T.gc = T.gc == null || Math.abs(target - T.gc) > 14 ? target : T.gc + (target - T.gc) * 0.06; }
    const center = T.gc == null ? (T.center == null ? 62 : T.center) : T.gc, span = 9;
    const row = lh / (span * 2 + 1);
    const yOf = function (m) { return lh / 2 - (m - center) * row; };
    // 半音ごとの段（うすい しま）
    for (let n = Math.floor(center - span - 1); n <= Math.ceil(center + span + 1); n++) {
      if (((n % 2) + 2) % 2) continue;
      c.fillStyle = 'rgba(244,244,240,.035)';
      c.fillRect(0, yOf(n) - row / 2, lw, row);
    }
    const bh = Math.max(6, row * 0.78);
    // バー
    for (let i = 0; i < notes.length; i++) {
      const n = notes[i];
      if (n.t1 < tL) continue;
      if (n.t0 > tR) break;
      const x = nowX + (n.t0 - ps) * pps, w = Math.max(3, (n.t1 - n.t0) * pps - 2), y = yOf(n.m + shift) - bh / 2;
      c.fillStyle = learn ? Yc : BAR;
      c.fillRect(x, y, w, bh);
      if (!learn) {
        // 合っていた所を 黄でぬる
        c.fillStyle = Yc;
        for (let k = 0; k < T.hits.length; k++) {
          const h = T.hits[k], a = Math.max(h.t0, n.t0), b = Math.min(h.t1, n.t1);
          if (b > a) c.fillRect(nowX + (a - ps) * pps, y, Math.max(1, (b - a) * pps), bh);
        }
      }
    }
    // 「いま」の線
    c.fillStyle = learn ? 'rgba(244,244,240,.5)' : Wc;
    c.fillRect(Math.round(nowX) - 1, 0, 2, lh);
    if (learn) {
      if (T.live != null) { c.fillStyle = Wc; c.beginPath(); c.arc(nowX, yOf(T.live), 6, 0, Math.PI * 2); c.fill(); }
      return;
    }
    // 声のあと（細い線）と、いまの声の玉
    c.lineWidth = 3; c.lineCap = 'round'; c.lineJoin = 'round';
    let prev = null;
    T.trail.forEach(function (p) {
      if (p.m == null) { prev = null; return; }
      const x = nowX + (p.s - ps) * pps, y = yOf(p.m);
      if (prev && Math.abs(p.m - prev.m) < 1.5) { c.strokeStyle = p.ok ? Wc : OFF; c.beginPath(); c.moveTo(prev.x, prev.y); c.lineTo(x, y); c.stroke(); }
      prev = { x: x, y: y, m: p.m };
    });
    const r = T.last;
    if (r && r.voiced) {
      const y = Math.max(10, Math.min(lh - 10, yOf(r.midi)));
      c.fillStyle = '#0c0c0c'; c.beginPath(); c.arc(nowX, y, 13, 0, Math.PI * 2); c.fill();
      c.fillStyle = r.ok ? Yc : Wc; c.beginPath(); c.arc(nowX, y, 10, 0, Math.PI * 2); c.fill();
    }
  }

  /* ---------- 結果 ---------- */
  function pct(a, b) { return b ? Math.round(a / b * 100) + '%' : '–'; }
  function mmss(sec) { sec = Math.max(0, Math.round(sec)); return Math.floor(sec / 60) + ':' + ('0' + (sec % 60)).slice(-2); }
  function finish() {
    stop();
    const t = T;
    if (t && t.yt) { try { const d = player && player.getVideoData && player.getVideoData(); if (d && d.title) src.title = String(d.title).slice(0, 80); } catch (e) {} }
    unmount();
    if (!t) { A.show('home'); return; }
    if (t.learn) {
      T = null;
      const old = SIM ? { notes: fakeGuide(60), tune: 0, cov: 0.62, dur: 60 } : t.L.build();
      old.tab = t.tab;
      if (t.ai) finishAi(t, old); else learnDone(old);
      return;
    }
    const gd = !!t.guide, all = t.sung + (gd ? t.out : 0);
    const few = all < MIN_SUNG_MS || (gd && t.sung < 3000);
    const rate = t.sung ? t.ok / t.sung : 0;
    $('sresNum').textContent = few ? '--' : Math.round(rate * 100);
    $('sresHead').textContent = few ? (gd && all >= MIN_SUNG_MS ? 'バーのある所で声が入りませんでした' : '声があまり入りませんでした') : rate >= 0.8 ? (gd ? 'ガイドによく合っている' : 'よく合っている') : rate >= 0.6 ? 'おおむね合っている' : 'ずれが多い';
    $('sresOkLbl').textContent = gd ? 'バーに合っていた' : '合っていた';
    $('sresSharpLbl').textContent = gd ? 'バーより高かった' : '少し高かった';
    $('sresFlatLbl').textContent = gd ? 'バーより低かった' : '少し低かった';
    $('sresOutLbl').textContent = gd ? 'ガイドのない部分（数えない）' : 'キーにない音';
    $('sresOk').textContent = few ? '–' : pct(t.ok, t.sung);
    $('sresSharp').textContent = few ? '–' : pct(t.sharp, t.sung);
    $('sresFlat').textContent = few ? '–' : pct(t.flat, t.sung);
    $('sresOut').textContent = few ? '–' : pct(t.out, gd ? all : t.sung);
    $('sresFine').textContent = gd ? 'バーは、アプリがこの曲をマイクで聞き取って作ったものです。間違っている所もあるので、数字は目安です。オクターブ違いは同じ音として数えます。'
      : '楽譜は使わず、曲のキー（音階）に合った高さで歌えているかを見ています。メロディそのものが合っているかは測れません。';
    // 10 秒ごとの棒（声が 1 秒以上入ったところだけ）
    const ch = $('sresChart'); ch.innerHTML = '';
    let worst = null;
    t.segs.forEach(function (s, i) {
      const bar = document.createElement('div'); bar.className = 'chart__bar';
      if (s.sung >= 1000) {
        const v = s.ok / s.sung;
        const fill = document.createElement('i'); fill.style.height = Math.max(4, v * 100) + '%';
        if (v < 0.5) fill.className = 'is-low';
        bar.appendChild(fill);
        if (s.sung >= 3000 && (!worst || v < worst.v)) worst = { v: v, i: i };
      }
      bar.title = mmss(i * 10);
      ch.appendChild(bar);
    });
    ch.hidden = few || t.segs.length < 2;
    let hint;
    if (few) hint = 'スマホを口に近づけて、曲より声が大きく入るようにしてください。曲の音が大きすぎるときは、少し下げます。';
    if (t.yt && !SIM) remember(few ? null : Math.round(rate * 100));
    if (!few) {
      const parts = [];
      if (!gd && !t.keyAt) parts.push(t.yt ? '曲の音があまり聞こえなかったので、音と音のあいだにずれていないかだけを見ました。イヤホンを外して、スピーカーで流してください。' : '曲の音があまり聞こえなかったので、音と音のあいだにずれていないかだけを見ました。');
      const big = Math.max(t.sharp, t.flat, gd ? 0 : t.out);
      if (rate >= 0.8) parts.push(gd ? 'ガイドによく合っています。' : 'とてもよく合っています。');
      else if (!gd && big === t.out && t.out / t.sung > 0.2) parts.push('曲のキーにない音が多めです。歌い出しの高さがずれていることが多いので、最初の1音を曲に合わせることを意識しましょう。「音程」の練習が役に立ちます。');
      else if (big === t.sharp && t.sharp / t.sung > 0.15) parts.push('少し高めに歌う癖があります。力を抜いて、気持ち低めを狙ってみましょう。');
      else if (big === t.flat && t.flat / t.sung > 0.15) parts.push('少し低めに歌う癖があります。高い音で届いていないことが多いので、息をしっかり出してみましょう。');
      else parts.push('おおむね合っています。伸ばす音をまっすぐ保つと、さらに上がります。「ロングトーン」の練習が役に立ちます。');
      if (worst && worst.v < 0.6 && t.segs.length >= 3) parts.push('最もずれたのは' + (t.yt ? '動画の ' : ' ') + mmss(worst.i * 10) + '〜' + mmss(worst.i * 10 + 10) + ' あたりです。そこだけ繰り返してみましょう。');
      hint = parts.join('');
      const st = A.store(), log = st.songLog || (st.songLog = []);
      log.push({ at: new Date().toISOString().slice(0, 10), rate: Math.round(rate * 100), sec: Math.round(t.sung / 1000), g: gd ? 1 : 0 });
      if (log.length > 200) log.shift();
      A.save();
    }
    $('sresHint').textContent = hint;
    // ガイドがまだない動画なら、作る入口を出す
    $('btnSongLearn').hidden = !(t.yt && !gd);
    T = null;
    A.show('songres');
  }
  // AI のある聞かせる回のおわり：のこりを計算してからバーにする。だめなら今のやり方のガイド
  function finishAi(t, old) {
    const ai = t.ai, p = ai.finish(), total = Math.max(0.5, ai.pending), vid = src;
    say('AIで仕上げ中。少し待つ', ''); setState('AIで仕上げ中');
    $('songUnit').textContent = '% 仕上げ'; $('songPct').textContent = '0';
    const timer = setInterval(function () { $('songPct').textContent = Math.max(0, Math.min(99, Math.round((1 - ai.pending / total) * 100))); }, 300);
    p.then(function (frames) {
      clearInterval(timer);
      AI.release();
      let g = null;
      if (frames && frames.length > 200) {
        const lag = alignLag(frames, old.notes);
        g = ME.fromF0(frames.map(function (f) { return { t: f.t + lag, m: f.m }; }));
        g.lag = lag; g.rt = ai.sec ? ai.ms / 1000 / ai.sec : 0;
        // v0.12：AI のすきまを、同時に聞いていた前の方式のバーでうめる（部屋のまねで ひろえた 49→60%・正しさ 88→87%）
        if (g.notes.length >= 8) {
          const n0 = g.notes.length;
          g.notes = ME.fill(g.notes, old.notes);
          g.filled = g.notes.length - n0;
          let sum = 0; g.notes.forEach(function (x) { sum += x.t1 - x.t0; });
          g.cov = Math.min(1, sum / g.dur);
        }
        g.inDb = ai.rms ? Math.round(20 * Math.log10(ai.rms)) : -99;
        g.tab = t.tab;
      }
      // 調べるとき用（コンソールで UTAiLast）
      window.UTAiLast = { failed: ai.failed, err: ai.err ? String(ai.err.message || ai.err) : '', frames: frames ? frames.length : 0, voiced: frames ? frames.filter(function (f) { return f.m != null; }).length : 0, bars: g ? g.notes.length : 0, lag: g ? g.lag : 0, rt: g ? g.rt : 0, oldBars: old.notes.length, inDb: ai.rms ? Math.round(20 * Math.log10(ai.rms)) : -99 };
      const use = g && g.notes.length >= 8 ? g : old;
      if (!use.ai) use.aiFail = ai.failed ? 'err' : 'few';
      src = vid;
      learnDone(use, A.screen() !== 'song');
    });
  }
  // AI と今のやり方のバーの 時間のずれ（−0.3〜0.3 秒）。今のやり方は 歌う回と同じ道で時間を測っているので、そちらに合わせる
  function alignLag(frames, notes) {
    if (!notes || notes.length < 8) return 0;
    let best = 0, bestN = -1, zeroN = 0;
    for (let lag = -0.3; lag <= 0.301; lag += 0.02) {
      let n = 0;
      for (let i = 0; i < frames.length; i += 3) {
        const f = frames[i]; if (f.m == null) continue;
        const gs = ME.at(notes, f.t + lag, 0);
        if (gs.length && Math.abs(ME.diff(f.m, gs[0].m)) < 0.5) n++;
      }
      if (Math.abs(lag) < 0.001) zeroN = n;
      if (n > bestN) { bestN = n; best = lag; }
    }
    return bestN > 60 && bestN > zeroN * 1.08 ? Math.round(best * 100) / 100 : 0;
  }
  // 聞かせる回のおわり：バーにまとめて保存し、できあがりを見せる
  function learnDone(g, quiet) {
    const good = g.notes.length >= 8 && g.cov >= 0.06 && g.dur >= 20;
    if (good && !SIM) { saveGuide(g); remember(null); }
    if (quiet) return;   // 仕上げのあいだに ほかの画面へ行った：保存だけ
    const v = src, lo = g.notes.reduce(function (a, n) { return Math.min(a, n.m); }, 200), hi = g.notes.reduce(function (a, n) { return Math.max(a, n.m); }, 0);
    window.UTOut({
      label: '01 ・ SONG ・ GUIDE',
      head: good ? '<span>ガイドバー</span><b>' + g.notes.length + '</b><small>本を記録</small>' : '<em>メロディをあまり拾えませんでした</em>',
      rate: good ? 'ガイド完成' : '',
      rows: (good ? [{ k: '聞いた長さ', v: mmss(g.dur) }, { k: 'バーのある時間', v: Math.round(g.cov * 100) + '%' }] : [{ k: '聞いた長さ', v: mmss(g.dur) }, { k: '拾えたバー', v: g.notes.length + '本' }])
        .concat([{ k: '聞き取り', v: g.ai ? (g.filled ? 'AI＋かんたん' + g.filled + '本' : 'AI') : g.aiFail === 'err' ? 'かんたん（AIは失敗）' : g.aiFail ? 'かんたん（AIでは拾えず）' : 'かんたん' }])
        .concat(g.tab ? [{ k: '音の入口', v: '直接（パソコン）' }] : g.ai && g.inDb > -99 ? [{ k: 'マイクの音', v: (g.inDb < -45 ? '小さい ' : 'ふつう ') + g.inDb + 'dB' }] : []),
      plot: g.notes.length ? function (s) {
        const c = s.c, w = s.w, h = s.h, pad = 14, rows = Math.max(8, hi - lo + 1), rh = (h - pad * 2) / rows, end = Math.max(g.dur, g.notes[g.notes.length - 1].t1);
        c.fillStyle = Yc;
        g.notes.forEach(function (n) { c.fillRect(pad + n.t0 / end * (w - pad * 2), h - pad - (n.m - lo + 1) * rh, Math.max(1.5, (n.t1 - n.t0) / end * (w - pad * 2)), Math.max(2, rh - 1)); });
      } : null,
      plotH: 150,
      hint: good ? 'この曲のガイドバーを保存しました。次からは、流れてくるバーに合わせて歌えます。同じ動画を選ぶと自動で出ます。'
        : g.dur < 20 ? '聞いた時間が短すぎました。曲を最後まで（少なくとも20秒）聞かせてください。'
        : '歌手の声が入った動画か、「ガイドメロディあり」のカラオケ動画で試してください。伴奏だけの動画にはメロディが入っていません。音量を少し上げると拾いやすくなります。',
      fine: g.ai ? 'バーは、AI（RMVPE）がこの端末の中で歌声を聞き取って作ったものです。かんたんな聞き取りより正確ですが、間違う所もあります。' + (g.filled ? 'AIが拾えなかったすきまは、かんたんな聞き取りで補っています。' : '') + (!g.tab && g.inDb < -45 ? 'マイクに入った音が小さめです。端末の音量を上げると拾いやすくなります。' : '') + '端末の中だけに保存します。'
        : 'バーは、アプリがマイクで聞き取って作ったものです。伴奏の音を拾って、ところどころ間違うことがあります。端末の中だけに保存します。' + (g.aiFail === 'err' ? 'AIの聞き取りが途中で止まったので、かんたんな聞き取りで作りました。' : g.aiFail ? 'AIでは歌声をあまり拾えなかったので、かんたんな聞き取りで作りました。' : ''),
      againLabel: good ? 'このガイドで歌う' : 'もう一度聞かせる',
      again: function () { go({ id: v.id, t: 0, title: v.title || '' }, !good); },
      extraLabel: good && SH ? (PC ? 'スマホへ送る' : 'ほかの端末へ送る') : '',
      extra: function () { openSend({ id: v.id, title: v.title || '', ai: !!g.ai, tune: g.tune, cov: g.cov * 100, notes: g.notes }); }
    });
  }

  /* ---------- ガイドバーをほかの端末へ送る・受け取る（v0.13） ---------- */
  // リンク（…/utatore/#g=文字）にする。# より後ろはサーバーへ送られない
  function shareUrl(g) {
    const s = SH && SH.encode(g);
    if (!s) return '';
    const base = /^https:/.test(location.protocol) ? location.origin + location.pathname : 'https://kota19830730-eng.github.io/utatore/';
    return base + '#g=' + s;
  }
  let sendUrl = '';
  function openSend(g) {
    sendUrl = shareUrl(g);
    $('sendTtl').textContent = PC ? 'ガイドバーをスマホへ送る' : 'ガイドバーをほかの端末へ送る';
    $('sendName').textContent = g.title || 'YouTubeの動画';
    $('sendInfo').textContent = 'バー ' + g.notes.length + '本';
    $('sendUrl').value = sendUrl;
    $('sendMsg').textContent = '';
    const box = $('sendQr'), ok = !!(window.UTQr && sendUrl && window.UTQr.draw(box, sendUrl));
    box.hidden = !ok;
    $('sendQrYes').hidden = !ok; $('sendQrNo').hidden = ok;
    A.show('send');
  }
  $('btnSendCopy').addEventListener('click', function () {
    const done = function (ok) { $('sendMsg').textContent = ok ? 'コピーしました。メールやメッセージで自分のスマホへ送り、スマホで開いてください。' : 'コピーできませんでした。上のリンクを長押しして、コピーしてください。'; };
    try { navigator.clipboard.writeText(sendUrl).then(function () { done(true); }, function () { done(false); }); }
    catch (e) { try { $('sendUrl').select(); done(document.execCommand('copy')); } catch (e2) { done(false); } }
  });
  $('btnSendBack').addEventListener('click', function () { openYt(''); });
  // 受け取る：リンクで開かれたとき。端末の中に保存して、履歴の一番上に出す
  function receive() {
    const m = location.hash.match(/(?:^#|&)g=([A-Za-z0-9_-]+)/);
    if (!m || !SH) return false;
    try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {}
    const g = SH.decode(m[1]);
    if (!g) { openYt('ガイドバーのリンクが読み取れませんでした。リンクが途中で切れていないか確かめて、もう一度開いてください。'); return true; }
    const st = A.store(), gs = st.guides || (st.guides = {});
    gs[g.id] = { v: ME.VER, ai: g.ai ? 1 : 0, n: ME.pack(g), tune: g.tune, cov: g.cov, at: Date.now(), from: 1 };
    const old = (st.ytList || []).filter(function (p) { return p.id === g.id; })[0];
    st.ytList = [{ id: g.id, title: g.title || (old && old.title) || '', rate: old ? old.rate : null, at: new Date().toISOString().slice(0, 10) }].concat((st.ytList || []).filter(function (p) { return p.id !== g.id; })).slice(0, 30);
    A.save();
    openYt('', 'ガイドバーを受け取りました（' + g.notes.length + '本）。履歴の一番上の曲を押すと、バーに合わせて歌えます。');
    return true;
  }

  /* ---------- AI を入れる（YouTube の画面） ---------- */
  let aiErr = '';
  function aiBox(prog) {
    const box = $('aiBox');
    if (!AI || !AI.supported) { box.hidden = true; return; }
    box.hidden = false;
    const st = SIM && /aiready/.test(location.hash) ? 'ready' : AI.status(), btn = $('btnAi');
    if (prog != null) { $('aiTxt').innerHTML = '<b>AIを入れています ' + Math.floor(prog * 100) + '%</b>途中で止まっても、続きから入れ直せます。この画面のままお待ちください。'; btn.hidden = false; btn.disabled = true; btn.textContent = '入れています…'; return; }
    btn.disabled = false;
    if (st === 'ready') { $('aiTxt').innerHTML = '<b>AIでガイドバーを作ります</b>準備済み。歌声だけを聞き取るので、伴奏に強くなります。'; btn.hidden = true; return; }
    btn.hidden = false;
    if (st === 'partial') { $('aiTxt').innerHTML = '<b>AIの準備が途中です（' + AI.percent() + '%）</b>' + (aiErr ? '通信が切れました。' : '') + 'Wi-Fiにつないで、続きから入れてください。'; btn.textContent = '続きから入れる'; return; }
    $('aiTxt').innerHTML = '<b>AIでガイドバーを正確に</b>はじめに1回だけ、AIのファイル（186MB）をこの端末に入れます。Wi-Fiで。声や曲はどこにも送りません。';
    btn.textContent = 'AIを入れる（186MB）';
  }
  $('btnAi').addEventListener('click', function () {
    aiErr = '';
    aiBox(AI.percent() / 100);
    AI.download(function (p) { if (A.screen() === 'yt') aiBox(p); }).then(function () { aiBox(); }, function (e) { aiErr = String(e && e.message || e); aiBox(); });
  });

  $('btnSong').addEventListener('click', function () { A.show('songsrc'); });
  $('btnSrcBack').addEventListener('click', function () { A.show('home'); });
  $('btnSrcOther').addEventListener('click', function () { A.show('songtip'); });
  $('btnSrcYt').addEventListener('click', function () { openYt(''); });
  $('btnYtBack').addEventListener('click', function () { A.show('songsrc'); });
  $('btnYtPaste').addEventListener('click', async function () {
    try { const s = await navigator.clipboard.readText(); if (s) $('ytUrl').value = s.trim(); } catch (e) { $('ytUrl').focus(); }
  });
  function fromInput(learn) {
    const v = Y.parse($('ytUrl').value);
    if (!v) { openYt('YouTubeのリンクが読み取れませんでした。動画の「共有」からコピーして、貼り付けてください。'); return; }
    go(v, learn);
  }
  $('btnYtGo').addEventListener('click', function () { fromInput(false); });
  $('btnYtLearn').addEventListener('click', function () { fromInput(true); });
  $('ytUrl').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); fromInput(false); } });
  $('btnSongBack').addEventListener('click', function () { A.show('songsrc'); });
  $('btnSongGo').addEventListener('click', async function () { if (await A.startAudio()) start(); else A.show('home'); });
  $('btnSongEnd').addEventListener('click', finish);
  $('btnSongAgain').addEventListener('click', async function () { if (await A.startAudio()) start(src); });
  $('btnSongLearn').addEventListener('click', function () { if (src) go({ id: src.id, t: 0, title: src.title || '' }, true); });
  $('btnHome2').addEventListener('click', function () { A.show('home'); });
  window.addEventListener('resize', function () { if (A.screen() === 'song') size(); });
  document.addEventListener('visibilitychange', function () { if (document.hidden && T && A.screen() === 'song' && !SIM) finish(); });

  if (SIM) {
    const fakeSrc = { id: 'aaaaaaaaaa1', t: 0, title: '' };
    if (/tip/.test(location.hash)) A.show('songtip');
    else if (MODE === 'src') A.show('songsrc');
    else if (MODE === 'ytpick') {
      openYt(/err/.test(location.hash) ? 'この動画はここでは再生できません（外部での再生が禁止されているか、非公開の動画です）。別の動画を試してください。' : '');
      if (/arm/.test(location.hash)) setTimeout(function () { const d = document.querySelector('.pdel'); if (d) d.click(); }, 2000);   // &arm＝「もう一度」の見た目
    }
    else if (MODE === 'send') openSend({ id: fakeSrc.id, title: 'カラオケ 練習用の曲 その1', ai: true, tune: 0, cov: 62, notes: fakeGuide(200) });
    else if (MODE === 'got') openYt('', 'ガイドバーを受け取りました（325本）。履歴の一番上の曲を押すと、バーに合わせて歌えます。');
    else if (MODE === 'learn') start(fakeSrc, true, PC);
    else if (MODE === 'learnres') { src = fakeSrc; setTimeout(function () { learnDone(/aifill/.test(location.hash) ? { notes: fakeGuide(200), tune: 0, cov: 0.71, dur: 214, ai: true, filled: 12, inDb: -48 } : { notes: fakeGuide(200), tune: 0, cov: 0.62, dur: 214 }); }, 300); }   // &aifill＝AI＋うめた結果の見た目
    else { start(MODE === 'yt' || MODE === 'guide' || MODE === 'guideres' ? fakeSrc : null); if (MODE === 'res' || MODE === 'guideres') setTimeout(finish, 34000); }
  } else if (receive()) {
    // 送られてきたガイドバーを受け取った
  } else {
    // YouTube アプリの「共有」からうたトレを選んだとき（ホーム画面に入れてあるときだけ出る）
    try {
      const q = new URLSearchParams(location.search);
      const v = Y.parse([q.get('url'), q.get('text'), q.get('title')].filter(Boolean).join(' '));
      if (v) { $('ytUrl').value = 'https://youtu.be/' + v.id + (v.t ? '?t=' + v.t : ''); openYt(''); history.replaceState(null, '', location.pathname + location.hash); }
    } catch (e) {}
  }
})();
