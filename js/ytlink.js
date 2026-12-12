/* うたトレ：YouTube のリンクから動画の番号を取り出す（計算だけ・node でも動く）。
   共有の文（「曲名 https://youtu.be/…?si=…」）や、番号だけ（11 文字）でもよい。
   返すもの：{ id: 動画の番号, t: はじめる秒（なければ 0） }／読めなければ null */
(function (root) {
  'use strict';
  const ID = /^[\w-]{11}$/;

  function secs(v) {
    if (!v) return 0;
    if (/^\d+$/.test(v)) return +v;
    const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/.exec(v);
    return m ? (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0) : 0;
  }

  function fromUrl(text) {
    let u;
    try { u = new URL(text); } catch (e) { return null; }
    const host = u.hostname.toLowerCase().replace(/^(www|m|music)\./, '');
    let id = null;
    if (host === 'youtu.be') id = u.pathname.split('/')[1] || '';
    else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
      const m = /^\/(?:shorts|embed|live|v)\/([\w-]{11})(?:[/?#]|$)/.exec(u.pathname);
      id = m ? m[1] : u.pathname === '/watch' ? u.searchParams.get('v') : null;
    }
    if (!id || !ID.test(id)) return null;
    return { id: id, t: secs(u.searchParams.get('t') || u.searchParams.get('start') || '') };
  }

  function parse(text) {
    const s = String(text == null ? '' : text).trim();
    if (!s) return null;
    if (ID.test(s)) return { id: s, t: 0 };
    const urls = s.match(/https?:\/\/[^\s]+/g) || [];
    // 「youtu.be/…」のように https:// がないとき
    if (!urls.length) { const m = /(?:[\w-]+\.)*(?:youtube\.com|youtu\.be)\/[^\s]+/i.exec(s); if (m) urls.push('https://' + m[0]); }
    for (let i = 0; i < urls.length; i++) { const r = fromUrl(urls[i]); if (r) return r; }
    return null;
  }

  const api = { parse: parse };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.UTYt = api;
})(typeof window !== 'undefined' ? window : this);
