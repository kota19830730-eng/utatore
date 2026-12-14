/* うたトレ：ガイドバーを 1 本の短い文字にして、ほかの端末へ渡す（ブラウザでも node でも動く）。
   パソコンで作ったガイドバーを、リンク（…/utatore/#g=文字）でスマホへ送るのに使う（v0.13）。
   サーバーには送らない：# より後ろはブラウザの中だけで読まれる。
   中身（バイト）：版 1・印（1＝AI）・チューニング（セント＋128）・バーのある時間（%）・動画の番号 11 字・題の長さ・題（UTF-8・60 バイトまで）
                  ・バーごとに［前のバーの終わりからのすきま］［長さ］（どちらも 20ms きざみ・可変長）［高さ（1 本めはそのまま・あとは前との差）］
   使い方: const s = UTShare.encode({ id, title, ai, tune, cov, notes }); const g = UTShare.decode(s);  // だめなら null */
(function (root) {
  'use strict';
  const node = typeof module !== 'undefined' && module.exports;
  const STEP = 0.02, VER = 1, TITLE_MAX = 60;
  const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

  function utf8(s) {
    const out = [];
    for (const ch of s) {
      const c = ch.codePointAt(0), b = c < 0x80 ? [c] : c < 0x800 ? [0xc0 | c >> 6, 0x80 | c & 63] : c < 0x10000 ? [0xe0 | c >> 12, 0x80 | c >> 6 & 63, 0x80 | c & 63] : [0xf0 | c >> 18, 0x80 | c >> 12 & 63, 0x80 | c >> 6 & 63, 0x80 | c & 63];
      if (out.length + b.length > TITLE_MAX) break;      // 字のとちゅうで切らない
      for (let i = 0; i < b.length; i++) out.push(b[i]);
    }
    return out;
  }
  function unutf8(b) {
    let s = '';
    for (let i = 0; i < b.length;) {
      const c = b[i];
      if (c < 0x80) { s += String.fromCodePoint(c); i += 1; }
      else if (c < 0xe0) { s += String.fromCodePoint((c & 31) << 6 | b[i + 1] & 63); i += 2; }
      else if (c < 0xf0) { s += String.fromCodePoint((c & 15) << 12 | (b[i + 1] & 63) << 6 | b[i + 2] & 63); i += 3; }
      else { s += String.fromCodePoint((c & 7) << 18 | (b[i + 1] & 63) << 12 | (b[i + 2] & 63) << 6 | b[i + 3] & 63); i += 4; }
    }
    return s;
  }
  function varint(out, v) { v = Math.max(0, Math.round(v)); while (v >= 0x80) { out.push(v & 0x7f | 0x80); v = Math.floor(v / 128); } out.push(v); }
  function toB64(b) {
    let s = '';
    for (let i = 0; i < b.length; i += 3) {
      const n = b[i] << 16 | (b[i + 1] || 0) << 8 | (b[i + 2] || 0);
      s += B64[n >> 18] + B64[n >> 12 & 63] + (i + 1 < b.length ? B64[n >> 6 & 63] : '') + (i + 2 < b.length ? B64[n & 63] : '');
    }
    return s;
  }
  function fromB64(s) {
    const out = [];
    let acc = 0, bits = 0;
    for (let i = 0; i < s.length; i++) {
      const v = B64.indexOf(s[i]);
      if (v < 0) return null;
      acc = acc << 6 | v; bits += 6;
      if (bits >= 8) { bits -= 8; out.push(acc >> bits & 0xff); }
    }
    return out;
  }

  function encode(g) {
    if (!g || !/^[A-Za-z0-9_-]{11}$/.test(g.id || '') || !g.notes || !g.notes.length) return null;
    const b = [VER, g.ai ? 1 : 0, Math.max(0, Math.min(255, Math.round(g.tune || 0) + 128)), Math.max(0, Math.min(100, Math.round(g.cov || 0)))];
    for (let i = 0; i < 11; i++) b.push(g.id.charCodeAt(i));
    const t = utf8(g.title || '');
    b.push(t.length);
    for (let i = 0; i < t.length; i++) b.push(t[i]);
    let end = 0, pm = 0;
    g.notes.forEach(function (x, i) {
      const s = Math.max(end, Math.round(x.t0 / STEP)), e = Math.max(s + 1, Math.round(x.t1 / STEP));
      varint(b, s - end); varint(b, e - s);
      if (i === 0) b.push(x.m & 0xff); else { const d = x.m - pm; varint(b, d >= 0 ? d * 2 : -d * 2 - 1); }
      end = e; pm = x.m;
    });
    return toB64(b);
  }
  function decode(s) {
    try {
      const b = fromB64(String(s || ''));
      if (!b || b.length < 20 || b[0] !== VER) return null;
      let p = 4, id = '';
      for (let i = 0; i < 11; i++) id += String.fromCharCode(b[p++]);
      if (!/^[A-Za-z0-9_-]{11}$/.test(id)) return null;
      const tl = b[p++];
      if (tl > TITLE_MAX || p + tl > b.length) return null;
      const title = unutf8(b.slice(p, p + tl)); p += tl;
      const rd = function () { let v = 0, m = 1; for (;;) { if (p >= b.length) throw 0; const c = b[p++]; v += (c & 0x7f) * m; if (c < 0x80) return v; m *= 128; } };
      const notes = [];
      let end = 0, pm = 0;
      while (p < b.length) {
        const s0 = end + rd(), e = s0 + rd();
        let m;
        if (!notes.length) { if (p >= b.length) throw 0; m = b[p++]; } else { const z = rd(); m = pm + (z % 2 ? -(z + 1) / 2 : z / 2); }
        if (e <= s0 || m < 12 || m > 120 || e * STEP > 3600) return null;
        notes.push({ t0: Math.round(s0 * STEP * 100) / 100, t1: Math.round(e * STEP * 100) / 100, m: m });
        end = e; pm = m;
      }
      if (!notes.length) return null;
      return { id: id, title: title, ai: !!(b[1] & 1), tune: b[2] - 128, cov: b[3], notes: notes };
    } catch (e) { return null; }
  }

  const api = { encode: encode, decode: decode };
  if (node) module.exports = api; else root.UTShare = api;

  /* QR コード（v0.14）：vendor/qr/qrcode.js（qrcode-generator・MIT）で作って canvas にかく。
     box の中身を入れかえる。入りきらない長さ・部品がない ときは false（リンクだけで送る） */
  if (!node) root.UTQr = {
    draw: function (box, text) {
      try {
        if (typeof root.qrcode !== 'function') return false;
        const q = root.qrcode(0, 'L');           // 0＝入る中でいちばん小さい大きさを自動でえらぶ
        q.addData(text, 'Byte'); q.make();
        const n = q.getModuleCount(), Q = 4, S = 4, cv = document.createElement('canvas');   // まわりに 4 マスの白・1 マス 4 点
        cv.width = cv.height = (n + Q * 2) * S;
        const c = cv.getContext('2d');
        c.fillStyle = '#fff'; c.fillRect(0, 0, cv.width, cv.height);
        c.fillStyle = '#000';
        for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) c.fillRect((x + Q) * S, (y + Q) * S, S, S);
        cv.setAttribute('role', 'img'); cv.setAttribute('aria-label', 'ガイドバーのQRコード');
        box.innerHTML = ''; box.appendChild(cv);
        box.dataset.n = n;
        return true;
      } catch (e) { return false; }
    }
  };
})(typeof self !== 'undefined' ? self : this);
