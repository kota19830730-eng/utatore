/* うたトレ：01 メロディの 曲データと 採点（画面なし・node でも動く）
   n = [半音（主音が 0）, 拍, 文字]。文字がない曲は ドレミで出す。1 行 = 1 フレーズ。
   メロディの出どころ：ふるさと・春が来た・春の小川・きらきら星＝日本語版ウィキペディアの楽譜と照合（2026-12-26）。
   歌詞は 著作権の切れたもの（高野辰之・1947 年没）だけ。かえるの合唱・きらきら星の日本語歌詞は 切れていないので 入れない。
   春の小川は いま広く歌われる歌詞（林柳波の改作）が 切れていないので ドレミ。 */
(function (root) {
  'use strict';
  const D = { d: 0, r: 2, m: 4, f: 5, s: 7, l: 9, t: 11 };
  const NAME = { 0: 'ド', 2: 'レ', 4: 'ミ', 5: 'ファ', 7: 'ソ', 9: 'ラ', 11: 'シ' };
  // "s, d4 r8 d'2 _4"：, で 1 オクターブ下・' で上・_ は休み。数字は 拍（1＝四分・.5＝八分）
  function P(src, words) {
    const w = words ? words.split(' ') : null; let k = 0;
    return src.trim().split(/\s+/).map(function (x) {
      const m = /^([drmfslt_])([,']?)([\d.]*)$/.exec(x);
      const beats = m[3] ? +m[3] : 1;
      if (m[1] === '_') return [null, beats, ''];
      const st = D[m[1]] + (m[2] === ',' ? -12 : m[2] === "'" ? 12 : 0);
      return [st, beats, w ? w[k++] : NAME[D[m[1]]]];
    });
  }
  const TUNES = [
    { id: 'scale', name: 'ドレミファソ', by: '音階', bpm: 80, bar: 4, level: 1, ph: [
      P('d r m f s2 _2'), P('s f m r d2 _2'), P('d m s m d2 _2')] },
    { id: 'kaeru', name: 'かえるの合唱', by: 'ドイツ民謡', bpm: 100, bar: 4, level: 1, ph: [
      P('d r m f m r d _'), P('m f s l s f m _'), P('d _ d _ d _ d _'), P('d.5 d.5 r.5 r.5 m.5 m.5 f.5 f.5 m r d _')] },
    { id: 'kira', name: 'きらきら星', by: 'フランス民謡', bpm: 92, bar: 4, level: 1, ph: [
      P('d d s s l l s2'), P('f f m m r r d2'), P('s s f f m m r2'), P('s s f f m m r2'), P('d d s s l l s2'), P('f f m m r r d2')] },
    { id: 'haruga', name: '春が来た', by: '高野辰之・岡野貞一', bpm: 100, bar: 4, level: 2, ph: [
      P("s m.5 f.5 s l s m.5 f.5 s d'", 'は る が き た は る が き た'), P('l s m1.5 d.5 r3 _', 'ど こ に き た'),
      P("s l.5 s.5 m s d' r'.5 d'.5 l d'", 'や ま に き た さ と に き た'), P("s m' r'1.5 s.5 d'3 _", 'の に も き た')] },
    { id: 'ogawa', name: '春の小川', by: '高野辰之・岡野貞一', bpm: 100, bar: 4, level: 2, ph: [
      P("m s l s m s d' d' l l s m d r m _"), P("m s l s m s d' d' l l s m r m d _"),
      P("r m r s l l s l d' d' t l s s m _"), P("m s l s m s d' d' l l s m r m d _")] },
    { id: 'furusato', name: 'ふるさと', by: '高野辰之・岡野貞一', bpm: 84, bar: 3, level: 3, ph: [
      P('d d d r1.5 m.5 r m m f s2 _', 'う さ ぎ お い し か の や ま'),
      P('f s l m1.5 f.5 m r r t, d2 _', 'こ ぶ な つ り し か の か わ'),
      P('r.5 d.5 r s, d.5 r.5 m m f.5 m.5 f1.5 l.5 s.5 f.5 m _', 'ゆ ー め は い ー ま も め ー ぐ ー り ー て'),
      P('s s s d1.5 r.5 m f f r d2 _', 'わ す れ が た き ふ る さ と')] }
  ];
  // フレーズ → 音の一覧 [{m 半音, s はじまり拍, e おわり拍, w}] と 長さ
  function notes(ph) {
    let t = 0; const out = [];
    ph.forEach(function (n) { if (n[0] != null) out.push({ m: n[0], s: t, e: t + n[1], w: n[2] }); t += n[1]; });
    return { notes: out, beats: t };
  }
  function range(tune) {
    let lo = 99, hi = -99;
    tune.ph.forEach(function (p) { p.forEach(function (n) { if (n[0] != null) { lo = Math.min(lo, n[0]); hi = Math.max(hi, n[0]); } }); });
    return { lo: lo, hi: hi };
  }
  // 声の高さ（楽な声の番号）に 曲の まん中を 合わせる → 主音の番号
  function tonic(tune, base, shift) { const r = range(tune); return Math.round(base + 2 - (r.lo + r.hi) / 2) + (shift || 0); }

  const TOL = 0.5;
  const med = function (a) { const b = a.slice().sort(function (x, y) { return x - y; }), k = b.length >> 1; return b.length % 2 ? b[k] : (b[k - 1] + b[k]) / 2; };
  const fold = function (d) { return ((((d + 6) % 12) + 12) % 12) - 6; };
  /* 採点。ns=[{m,s,e}]（秒・m は 実際の音の番号）、frames=[{t 秒, m 番号 or null}]（同じ 0 秒）、lag0＝見こみの おくれ（秒）
     端末の音のおくれ＋人の出おくれを −0.05〜0.45 秒の中で さがす（いちばん合う所。同じなら 見こみに近い所）
     → { lag, res:[{r:'ok'|'hi'|'lo'|'none', d}], ok, n, shift（形は合っていて 全体に ずれている半音・なければ 0）} */
  function judge(ns, frames, lag0, lag) {
    function at(lg, off) {
      let k = 0;
      return ns.map(function (n) {
        const len = n.e - n.s, a = n.s + lg + Math.min(0.12, len * 0.25), b = n.e + lg - Math.min(0.1, len * 0.2);
        const got = []; let all = 0;
        while (k > 0 && frames[k - 1].t >= a) k--;
        while (k < frames.length && frames[k].t < a) k++;
        for (let i = k; i < frames.length && frames[i].t < b; i++) { all++; if (frames[i].m != null) got.push(fold(frames[i].m - n.m - (off || 0))); }
        if (got.length < 2 || got.length < all * 0.3) return { r: 'none', d: null, fit: 0 };
        const d = med(got);
        const fit = got.filter(function (x) { return Math.abs(x) <= TOL; }).length / all;
        return { r: Math.abs(d) <= TOL ? 'ok' : d > 0 ? 'hi' : 'lo', d: d, fit: fit };
      });
    }
    const okN = function (r) { return r.filter(function (x) { return x.r === 'ok'; }).length; };
    function search(off) {
      let best = null;
      const list = lag != null ? [lag] : []; if (lag == null) for (let g = -0.05; g <= 0.4501; g += 0.025) list.push(g);
      list.forEach(function (g) {
        const r = at(g, off), v = r.reduce(function (a, x) { return a + x.fit; }, 0) / ns.length - Math.abs(g - lag0) * 0.15;
        if (!best || v > best.v) best = { v: v, lag: g, res: r };
      });
      return best;
    }
    const b = search(0), ok = okN(b.res);
    let shift = 0;
    if (ok < ns.length * 0.5) {   // 形は 合っているのに 全体が ずれている（半音 1〜6 こ）
      let bs = null;
      for (let o = -6; o <= 6; o++) if (o) { const q = search(o), k = okN(q.res); if (k >= ns.length * 0.75 && k >= ok + ns.length * 0.4 && (!bs || k > bs.k)) bs = { k: k, o: o }; }
      if (bs) shift = bs.o;
    }
    return { lag: b.lag, res: b.res, ok: ok, n: ns.length, shift: shift };
  }
  const api = { TUNES: TUNES, notes: notes, range: range, tonic: tonic, judge: judge, fold: fold, TOL: TOL };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.UTTunes = api;
})(typeof window !== 'undefined' ? window : globalThis);
