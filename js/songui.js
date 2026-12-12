/* うたトレ：曲に 合わせて 歌う 画面（計算は song.js）。
   べつの スピーカーで 曲を ながし、スマホを 口の 近くで もって 歌う。正解の 楽譜は ない ので、
   「曲の キー（音階）の 音に ±35 セントで 乗って いるか」を その場で 色で 見せる。
   テスト用：#sim=song:ok／song:off／song:res（にせの 声で 画面を 出す） */
(function () {
  'use strict';
  const A = window.UTApp, $ = A.$, SG = window.UTSong;
  const SEG_MS = 10000;      // けっかの グラフ：10 秒ごと
  const MIN_SUNG_MS = 5000;  // これより 声が 少ない ときは けっかを 出さない
  let eng = null, T = null, lock = null;
  const cv = $('songLane');
  let lw = 0, lh = 0, dpr = 1;

  function start() {
    eng = new SG.Engine(A.sampleRate());
    T = { at: A.now(), sung: 0, ok: 0, sharp: 0, flat: 0, out: 0, segs: [], trail: [], center: null, last: null, keyAt: 0 };
    $('songPct').textContent = '–';
    $('songState').textContent = '曲を 聞いて いるよ…';
    say('曲を ながして、歌って みよう', '');
    A.show('song');
    requestAnimationFrame(size);
    try { if (navigator.wakeLock) navigator.wakeLock.request('screen').then(function (l) { lock = l; }).catch(function () {}); } catch (e) {}
  }
  function stop() { try { if (lock) lock.release(); } catch (e) {} lock = null; }
  function say(t, cls) { const el = $('songSay'); if (el.textContent !== t) el.textContent = t; el.className = 'say' + (cls ? ' ' + cls : ''); }

  // テスト用の にせの 声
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
    if (A.sim.indexOf('song') === 0) r = fake(t);
    else { const b = A.frame(); if (!b) return; r = eng.push(b, dt); }
    T.last = r;
    if (r.keyKnown && !T.keyAt) { T.keyAt = t; $('songState').textContent = 'キーが わかったよ'; }
    T.trail.push({ t: t, m: r.voiced ? r.midi : null, ok: r.ok });
    while (T.trail.length && t - T.trail[0].t > 6000) T.trail.shift();
    if (r.voiced) {
      T.sung += dt;
      const si = Math.floor((t - T.at) / SEG_MS);
      while (T.segs.length <= si) T.segs.push({ sung: 0, ok: 0 });
      T.segs[si].sung += dt;
      if (r.ok) { T.ok += dt; T.segs[si].ok += dt; }
      else if (!r.inScale) T.out += dt;
      else if (r.cents > 0) T.sharp += dt;
      else T.flat += dt;
      T.center = T.center == null ? r.midi : T.center + (r.midi - T.center) * Math.min(1, dt / 1500);
      if (r.ok) say('いいね！ 合ってるよ', 'is-ok');
      else if (!r.inScale) say(r.cents > 0 ? 'となりの 音に ずれてるよ。すこし ひくく' : 'となりの 音に ずれてるよ。すこし 高く', '');
      else say(r.cents > 0 ? 'ちょっと 高い' : 'ちょっと ひくい', '');
    } else if (T.sung < 500) say('曲を ながして、歌って みよう', '');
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
    if (!lw || !T || A.screen() !== 'song') return;
    const c = cv.getContext('2d');
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, lw, lh);
    const center = T.center == null ? 60 : T.center, span = 8;   // 上下 8 半音
    const row = lh / (span * 2 + 1);
    const yOf = function (m) { return lh / 2 - (m - center) * row; };
    const scale = A.sim.indexOf('song') === 0 ? (T.last && T.last.keyKnown ? [1, 0, 1, 0, 1, 1, 0, 1, 0, 1, 0, 1] : null) : eng.scale();
    // 音の 段：曲の キーに ある 音は 明るい 帯（まん中 ±35 セントが 合ってる はんい）
    const lo = Math.floor(center - span - 1), hi = Math.ceil(center + span + 1);
    c.font = '800 12px ' + getComputedStyle(document.body).fontFamily;
    c.textBaseline = 'middle'; c.textAlign = 'left';
    for (let n = lo; n <= hi; n++) {
      const y = yOf(n), pc = ((n % 12) + 12) % 12;
      const on = !scale || scale[pc];
      if (on) {
        c.fillStyle = scale ? 'rgba(34,190,128,.20)' : 'rgba(255,255,255,.07)';
        c.fillRect(0, y - row * 0.35, lw, row * 0.7);
        if (scale) { c.fillStyle = 'rgba(255,255,255,.45)'; c.fillText(SG.NAMES[pc], 10, y); }
      }
    }
    // 声の あと（合ってる＝みどり・ずれてる＝オレンジ）
    const bx = lw * 0.72, t = A.now(), pxPerMs = bx / 6000;
    c.lineWidth = 6; c.lineCap = 'round'; c.lineJoin = 'round';
    let prev = null;
    T.trail.forEach(function (p) {
      if (p.m == null) { prev = null; return; }
      const x = bx - (t - p.t) * pxPerMs, y = yOf(p.m);
      if (prev && Math.abs(p.m - prev.m) < 1.5) {
        c.strokeStyle = p.ok ? '#2fd08f' : '#f2762e';
        c.beginPath(); c.moveTo(prev.x, prev.y); c.lineTo(x, y); c.stroke();
      } else {
        c.fillStyle = p.ok ? '#2fd08f' : '#f2762e';
        c.beginPath(); c.arc(x, y, 3, 0, Math.PI * 2); c.fill();
      }
      prev = { x: x, y: y, m: p.m };
    });
    const r = T.last;
    if (r && r.voiced) {
      const y = yOf(r.midi);
      c.fillStyle = r.ok ? '#2fd08f' : '#f2762e';
      c.beginPath(); c.arc(bx, y, 14, 0, Math.PI * 2); c.fill();
      c.strokeStyle = '#fff'; c.lineWidth = 3; c.stroke();
    }
  }

  function pct(a, b) { return b ? Math.round(a / b * 100) + '%' : '–'; }
  function finish() {
    stop();
    const t = T;
    if (!t) { A.show('home'); return; }
    const few = t.sung < MIN_SUNG_MS;
    const rate = t.sung ? t.ok / t.sung : 0;
    $('sresHead').textContent = few ? '声が あまり 入らなかったよ' : '合ってた 時間 ' + Math.round(rate * 100) + '%';
    $('sresOk').textContent = few ? '–' : pct(t.ok, t.sung);
    $('sresSharp').textContent = few ? '–' : pct(t.sharp, t.sung);
    $('sresFlat').textContent = few ? '–' : pct(t.flat, t.sung);
    $('sresOut').textContent = few ? '–' : pct(t.out, t.sung);
    // 10 秒ごとの 棒（声が 1 秒 いじょう 入った ところだけ）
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
    if (few) hint = 'スマホを 口に 近づけて、曲より 声が 大きく 入るように して みてね。曲の 音が 大きすぎる ときは 少し 下げよう。';
    else {
      const parts = [];
      if (!t.keyAt) parts.push('曲の 音が あまり 聞こえなかったので、音と 音の あいだに ずれて いないか だけを 見たよ。');
      const big = Math.max(t.sharp, t.flat, t.out);
      if (rate >= 0.8) parts.push('とても よく 合って いるよ。');
      else if (big === t.out && t.out / t.sung > 0.2) parts.push('曲の キーに ない 音が 多め。歌い出しの 高さが ずれて いる ことが 多いので、はじめの 1音を 曲に 合わせる ことを 意識して みよう。「1つの 音を 合わせる」れんしゅうが 役に 立つよ。');
      else if (big === t.sharp && t.sharp / t.sung > 0.15) parts.push('少し 高めに 歌う くせが あるよ。力を ぬいて、気持ち ひくめを ねらって みよう。');
      else if (big === t.flat && t.flat / t.sung > 0.15) parts.push('少し ひくめに 歌う くせが あるよ。高い 音で とどいて いない ことが 多いので、息を しっかり 出して みよう。');
      else parts.push('だいたい 合って いるよ。のばす 音を まっすぐ たもつと、もっと 上がるよ。');
      if (worst && worst.v < 0.6 && t.segs.length >= 3) parts.push('いちばん ずれたのは ' + mmss(worst.i * 10) + '〜' + mmss(worst.i * 10 + 10) + ' あたり。そこだけ くり返して みよう。');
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

  $('btnSong').addEventListener('click', function () { A.show('songtip'); });
  $('btnSongBack').addEventListener('click', function () { A.show('home'); });
  $('btnSongGo').addEventListener('click', async function () { if (await A.startAudio()) start(); else A.show('home'); });
  $('btnSongEnd').addEventListener('click', finish);
  $('btnSongAgain').addEventListener('click', async function () { if (await A.startAudio()) start(); });
  $('btnHome2').addEventListener('click', function () { A.show('home'); });
  window.addEventListener('resize', function () { if (A.screen() === 'song') size(); });
  document.addEventListener('visibilitychange', function () { if (document.hidden && T && A.screen() === 'song' && A.sim.indexOf('song') !== 0) finish(); });

  if (A.sim.indexOf('song') === 0) {
    if (/tip/.test(location.hash)) A.show('songtip');
    else { start(); if (A.sim === 'song:res') setTimeout(finish, 34000); }
  }
})();
