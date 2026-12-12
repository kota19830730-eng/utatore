/* うたトレ：曲に合わせて歌う画面（計算は song.js）。
   べつのスピーカーで曲をながし、スマホを口の近くでもって歌う。正解の楽譜はないので、
   「曲のキー（音階）の音に ±35 セントで乗っているか」をその場で色で見せる。
   曲は「べつの機器」か「YouTube の動画（この画面の中で流す）」。YouTube の音の中身はのぞけないので、
   どちらもマイクで聞いて判定する。動画が止まっているあいだは数えない。
   テスト用：#sim=song:ok／song:off／song:res／song:src／song:ytpick／song:yt（にせの声で画面を出す） */
(function () {
  'use strict';
  const A = window.UTApp, $ = A.$, SG = window.UTSong, Y = window.UTYt;
  const SIM = A.sim.indexOf('song') === 0;
  const PICKS = 6;           // 「前に歌った動画」に出す数
  let src = null;            // null＝べつの機器／{ id, t, title }＝YouTube
  let player = null, ytState = -1, apiP = null;
  const SEG_MS = 10000;      // けっかのグラフ：10 秒ごと
  const MIN_SUNG_MS = 5000;  // これより声が少ないときはけっかを出さない
  let eng = null, T = null, lock = null;
  const cv = $('songLane');
  let lw = 0, lh = 0, dpr = 1;

  function start(v) {
    src = v || null;
    eng = new SG.Engine(A.sampleRate());
    T = { at: A.now(), sung: 0, ok: 0, sharp: 0, flat: 0, out: 0, segs: [], trail: [], center: null, last: null, keyAt: 0, yt: !!src };
    $('songPct').textContent = '–';
    setState(src ? '動画を読みこんでいます' : '曲を聞いています');
    say(src ? '動画が始まったら、歌ってみよう' : '曲を流して、歌ってみよう', '');
    $('ytBox').hidden = !src;
    A.show('song');
    if (src) mount();
    requestAnimationFrame(size);
    try { if (navigator.wakeLock) navigator.wakeLock.request('screen').then(function (l) { lock = l; }).catch(function () {}); } catch (e) {}
  }
  function stop() { try { if (lock) lock.release(); } catch (e) {} lock = null; }
  function setState(t) { const el = $('songState'); if (el.textContent !== t) el.textContent = t; }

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
      if (src.t) vars.start = src.t;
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
    openYt(code === 'net' ? 'YouTubeにつながりませんでした。電波をたしかめて、もういちど押してください。'
      : code === 100 || code === 101 || code === 150 ? 'この動画は、ここでは流せません（YouTubeの外で流せない設定か、公開されていない動画です）。べつの動画をためしてください。'
      : 'この動画は流せませんでした。べつの動画をためしてください。');
  }
  // いま動画の何ミリ秒めか（べつの機器のときは、はじめてからの時間）
  function pos(t) {
    if (T.yt && player && player.getCurrentTime) { try { const s = player.getCurrentTime(); if (isFinite(s) && s >= 0) return s * 1000; } catch (e) {} }
    return t - T.at;
  }
  function picks() { const l = A.store().ytList; return SIM && A.sim === 'song:ytpick' ? [{ id: 'aaaaaaaaaa1', title: 'カラオケ れんしゅう用の曲 その1（ガイドメロディなし）', rate: 72 }, { id: 'aaaaaaaaaa2', title: 'カラオケ れんしゅう用の曲 その2', rate: 58 }, { id: 'aaaaaaaaaa3', title: 'ピアノばんそう ゆっくり', rate: null }] : (l || []); }
  function openYt(err) {
    const list = picks().slice(0, PICKS), box = $('ytPicks');
    box.innerHTML = '';
    list.forEach(function (p) {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'pick';
      const name = document.createElement('span'); name.textContent = p.title || 'YouTubeの動画';
      const r = document.createElement('b'); r.textContent = p.rate == null ? '–' : p.rate + '%';
      b.appendChild(name); b.appendChild(r);
      b.addEventListener('click', function () { go({ id: p.id, t: 0, title: p.title || '' }); });
      box.appendChild(b);
    });
    $('ytPicksBox').hidden = !list.length;
    const e = $('ytErr'); e.textContent = err || ''; e.hidden = !err;
    A.show('yt');
  }
  async function go(v) { if (await A.startAudio()) start(v); else A.show('home'); }
  function remember(rate) {
    const st = A.store(), l = (st.ytList || []).filter(function (p) { return p.id !== src.id; });
    const old = (st.ytList || []).filter(function (p) { return p.id === src.id; })[0];
    l.unshift({ id: src.id, title: src.title || (old && old.title) || '', rate: rate == null ? (old ? old.rate : null) : rate, at: new Date().toISOString().slice(0, 10) });
    st.ytList = l.slice(0, 30);
    A.save();
  }
  function say(t, cls) { const el = $('songSay'); if (el.textContent !== t) el.textContent = t; el.className = 'say' + (cls ? ' ' + cls : ''); }

  // テスト用のにせの声
  function fake(t) {
    const e = (t - T.at) / 1000, mode = A.sim.slice(5);
    const mel = [60, 62, 64, 65, 67, 65, 64, 62];
    const note = mel[Math.floor(e / 0.5) % mel.length];
    const off = mode !== 'ok';
    const offKey = off && Math.floor(e / 3) % 3 === 1;
    const wob = 0.12 * Math.sin(e * 30);
    const midi = note + wob + (offKey ? 1 : 0) + (off && !offKey && Math.floor(e / 3) % 3 === 2 ? 0.45 : 0);
    const voiced = (e % 4) > 0.5 && e > 1;
    const near = Math.round(midi), inScale = [1, 0, 1, 0, 1, 1, 0, 1, 0, 1, 0, 1][near % 12] === 1;
    const cents = (midi - near) * 100;
    return { voiced: voiced, midi: voiced ? midi : null, cents: cents, inScale: inScale, ok: voiced && Math.abs(cents) <= SG.OK_CENTS && inScale, keyKnown: e > 2, tune: 0 };
  }

  A.tickers.song = function (dt) {
    if (!T) return;
    const t = A.now();
    let r;
    if (SIM) r = fake(t);
    else {
      if (T.yt) {
        // 動画が流れているあいだだけ数える（止まっている・読みこみ中・広告の前は数えない）
        if (ytState !== 1) { setState(ytState === 2 ? '止まっています' : ytState === 3 ? '読みこんでいます' : player ? '動画をタップして再生' : '動画を読みこんでいます'); draw(); return; }
        setState(T.keyAt ? 'キーがわかりました' : '曲を聞いています');
      }
      const b = A.frame(); if (!b) return; r = eng.push(b, dt);
    }
    T.last = r;
    $('songNum').classList.toggle('is-ok', !!r.ok);
    if (r.keyKnown && !T.keyAt) { T.keyAt = t; setState('キーがわかりました'); }
    T.trail.push({ t: t, m: r.voiced ? r.midi : null, ok: r.ok });
    while (T.trail.length && t - T.trail[0].t > 6000) T.trail.shift();
    if (r.voiced) {
      T.sung += dt;
      const si = Math.min(2160, Math.floor(pos(t) / SEG_MS));
      while (T.segs.length <= si) T.segs.push({ sung: 0, ok: 0 });
      T.segs[si].sung += dt;
      if (r.ok) { T.ok += dt; T.segs[si].ok += dt; }
      else if (!r.inScale) T.out += dt;
      else if (r.cents > 0) T.sharp += dt;
      else T.flat += dt;
      T.center = T.center == null ? r.midi : T.center + (r.midi - T.center) * Math.min(1, dt / 1500);
      if (r.ok) say('合っている', 'is-ok');
      else if (!r.inScale) say(r.cents > 0 ? 'となりの音にずれている。少しひくく' : 'となりの音にずれている。少し高く', '');
      else say(r.cents > 0 ? '少し高い' : '少しひくい', '');
    } else if (T.sung < 500) say(T.yt ? '動画が始まったら、歌ってみよう' : '曲を流して、歌ってみよう', '');
    if (T.sung > 1500) $('songPct').textContent = Math.round(T.ok / T.sung * 100);
    draw();
  };

  function size() {
    const r = cv.getBoundingClientRect();
    dpr = Math.min(3, window.devicePixelRatio || 1);
    lw = r.width; lh = r.height;
    cv.width = Math.round(lw * dpr); cv.height = Math.round(lh * dpr);
    draw();
  }
  function draw() {
    if (!T || A.screen() !== 'song') return;
    if (!lw || Math.abs(cv.clientWidth - lw) > 1 || Math.abs(cv.clientHeight - lh) > 1) { const r0 = cv.getBoundingClientRect(); if (!r0.width) return; dpr = Math.min(3, window.devicePixelRatio || 1); lw = r0.width; lh = r0.height; cv.width = Math.round(lw * dpr); cv.height = Math.round(lh * dpr); }
    const c = cv.getContext('2d');
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, lw, lh);
    const center = T.center == null ? 60 : T.center, span = 8;   // 上下 8 半音
    const row = lh / (span * 2 + 1);
    const yOf = function (m) { return lh / 2 - (m - center) * row; };
    const scale = SIM ? (T.last && T.last.keyKnown ? [1, 0, 1, 0, 1, 1, 0, 1, 0, 1, 0, 1] : null) : eng.scale();
    // 音の段：曲のキーにある音は明るい帯（まん中 ±35 セントが合ってるはんい）
    const lo = Math.floor(center - span - 1), hi = Math.ceil(center + span + 1);
    c.font = '500 11px ' + getComputedStyle(document.body).fontFamily;
    c.textBaseline = 'middle'; c.textAlign = 'left';
    for (let n = lo; n <= hi; n++) {
      const y = yOf(n), pc = ((n % 12) + 12) % 12;
      const on = !scale || scale[pc];
      if (on) {
        c.fillStyle = scale ? 'rgba(95,211,154,.10)' : 'rgba(255,255,255,.035)';
        c.fillRect(0, y - row * 0.35, lw, row * 0.7);
        if (scale) { c.fillStyle = '#5d656c'; c.fillText(SG.NAMES[pc], 22, y); }
      }
    }
    // 声のあと（合ってる＝みどり・ずれてる＝オレンジ）
    const bx = lw * 0.72, t = A.now(), pxPerMs = bx / 6000;
    c.lineWidth = 3; c.lineCap = 'round'; c.lineJoin = 'round';
    let prev = null;
    T.trail.forEach(function (p) {
      if (p.m == null) { prev = null; return; }
      const x = bx - (t - p.t) * pxPerMs, y = yOf(p.m);
      if (prev && Math.abs(p.m - prev.m) < 1.5) {
        c.strokeStyle = p.ok ? '#5fd39a' : '#f0a437';
        c.beginPath(); c.moveTo(prev.x, prev.y); c.lineTo(x, y); c.stroke();
      } else {
        c.fillStyle = p.ok ? '#5fd39a' : '#f0a437';
        c.beginPath(); c.arc(x, y, 1.5, 0, Math.PI * 2); c.fill();
      }
      prev = { x: x, y: y, m: p.m };
    });
    const r = T.last;
    if (r && r.voiced) {
      const y = yOf(r.midi);
      c.fillStyle = r.ok ? '#5fd39a' : '#f0a437';
      if (r.ok) { c.shadowColor = '#5fd39a'; c.shadowBlur = 20; }
      c.beginPath(); c.arc(bx, y, 8, 0, Math.PI * 2); c.fill();
      c.shadowBlur = 0;
    }
  }

  function pct(a, b) { return b ? Math.round(a / b * 100) + '%' : '–'; }
  function finish() {
    stop();
    const t = T;
    if (t && t.yt) { try { const d = player && player.getVideoData && player.getVideoData(); if (d && d.title) src.title = String(d.title).slice(0, 80); } catch (e) {} }
    unmount();
    if (!t) { A.show('home'); return; }
    const few = t.sung < MIN_SUNG_MS;
    const rate = t.sung ? t.ok / t.sung : 0;
    $('sresHead').textContent = few ? '声があまり入りませんでした' : '合っていた時間 ' + Math.round(rate * 100) + '%';
    $('sresOk').textContent = few ? '–' : pct(t.ok, t.sung);
    $('sresSharp').textContent = few ? '–' : pct(t.sharp, t.sung);
    $('sresFlat').textContent = few ? '–' : pct(t.flat, t.sung);
    $('sresOut').textContent = few ? '–' : pct(t.out, t.sung);
    // 10 秒ごとの棒（声が 1 秒いじょう入ったところだけ）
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
    if (few) { /* 下の助言は出さない */ }
    else {
      const parts = [];
      if (!t.keyAt) parts.push(t.yt ? '曲の音があまり聞こえなかったので、音と音のあいだにずれていないかだけを見ました。イヤホンを外して、スピーカーで流してください。' : '曲の音があまり聞こえなかったので、音と音のあいだにずれていないかだけを見ました。');
      const big = Math.max(t.sharp, t.flat, t.out);
      if (rate >= 0.8) parts.push('とてもよく合っています。');
      else if (big === t.out && t.out / t.sung > 0.2) parts.push('曲のキーにない音が多めです。歌い出しの高さがずれていることが多いので、はじめの1音を曲に合わせることを意識しましょう。「音を合わせる」の練習が役に立ちます。');
      else if (big === t.sharp && t.sharp / t.sung > 0.15) parts.push('少し高めに歌うくせがあります。力をぬいて、気持ちひくめをねらってみましょう。');
      else if (big === t.flat && t.flat / t.sung > 0.15) parts.push('少しひくめに歌うくせがあります。高い音でとどいていないことが多いので、息をしっかり出してみましょう。');
      else parts.push('だいたい合っています。のばす音をまっすぐ保つと、もっと上がります。「まっすぐのばす」の練習が役に立ちます。');
      if (worst && worst.v < 0.6 && t.segs.length >= 3) parts.push('いちばんずれたのは' + (t.yt ? '動画の ' : ' ') + mmss(worst.i * 10) + '〜' + mmss(worst.i * 10 + 10) + ' あたりです。そこだけくり返してみましょう。');
      hint = parts.join('');
      const st = A.store(), log = st.songLog || (st.songLog = []);
      log.push({ at: new Date().toISOString().slice(0, 10), rate: Math.round(rate * 100), sec: Math.round(t.sung / 1000) });
      if (log.length > 200) log.shift();
      A.save();
    }
    $('sresHint').textContent = hint;
    T = null;
    A.show('songres');
  }
  function mmss(sec) { return Math.floor(sec / 60) + ':' + ('0' + (sec % 60)).slice(-2); }

  $('btnSong').addEventListener('click', function () { A.show('songsrc'); });
  $('btnSrcBack').addEventListener('click', function () { A.show('home'); });
  $('btnSrcOther').addEventListener('click', function () { A.show('songtip'); });
  $('btnSrcYt').addEventListener('click', function () { openYt(''); });
  $('btnYtBack').addEventListener('click', function () { A.show('songsrc'); });
  $('btnYtPaste').addEventListener('click', async function () {
    try { const s = await navigator.clipboard.readText(); if (s) $('ytUrl').value = s.trim(); } catch (e) { $('ytUrl').focus(); }
  });
  $('btnYtGo').addEventListener('click', function () {
    const v = Y.parse($('ytUrl').value);
    if (!v) { openYt('YouTubeのリンクが読み取れませんでした。動画の「共有」からコピーして、はりつけてください。'); return; }
    go(v);
  });
  $('ytUrl').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); $('btnYtGo').click(); } });
  $('btnSongBack').addEventListener('click', function () { A.show('songsrc'); });
  $('btnSongGo').addEventListener('click', async function () { if (await A.startAudio()) start(); else A.show('home'); });
  $('btnSongEnd').addEventListener('click', finish);
  $('btnSongAgain').addEventListener('click', async function () { if (await A.startAudio()) start(src); });
  $('btnHome2').addEventListener('click', function () { A.show('home'); });
  window.addEventListener('resize', function () { if (A.screen() === 'song') size(); });
  document.addEventListener('visibilitychange', function () { if (document.hidden && T && A.screen() === 'song' && A.sim.indexOf('song') !== 0) finish(); });

  if (SIM) {
    if (/tip/.test(location.hash)) A.show('songtip');
    else if (A.sim === 'song:src') A.show('songsrc');
    else if (A.sim === 'song:ytpick') openYt(/err/.test(location.hash) ? 'この動画は、ここでは流せません（YouTubeの外で流せない設定か、公開されていない動画です）。べつの動画をためしてください。' : '');
    else { start(A.sim === 'song:yt' ? { id: 'aaaaaaaaaa1', t: 0, title: '' } : null); if (A.sim === 'song:res') setTimeout(finish, 34000); }
  } else {
    // YouTube アプリの「共有」からうたトレを選んだとき（ホーム画面に入れてあるときだけ出る）
    try {
      const q = new URLSearchParams(location.search);
      const v = Y.parse([q.get('url'), q.get('text'), q.get('title')].filter(Boolean).join(' '));
      if (v) { $('ytUrl').value = 'https://youtu.be/' + v.id + (v.t ? '?t=' + v.t : ''); openYt(''); history.replaceState(null, '', location.pathname + location.hash); }
    } catch (e) {}
  }
})();
