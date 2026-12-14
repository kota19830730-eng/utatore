// node tools/test_share.js：ガイドバーを文字にして、もどす（js/share.js）
const S = require('../js/share.js');
let ng = 0;
function ok(name, c, extra) { if (!c) ng++; console.log((c ? 'ok  ' : 'NG  ') + name + (extra ? '  ' + extra : '')); }
let seed = 7; function rnd() { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; }
function song(n) { const a = []; let t = 12, m = 62; for (let i = 0; i < n; i++) { t += rnd() < 0.2 ? 1 + rnd() * 6 : rnd() * 0.15; const d = 0.2 + rnd() * 1.2; m = Math.max(48, Math.min(84, m + Math.round((rnd() - 0.5) * 8))); a.push({ t0: Math.round(t * 100) / 100, t1: Math.round((t + d) * 100) / 100, m: m }); t += d; } return a; }

const g = { id: 'dQw4w9WgXcQ', title: '夜に駆ける ／ テスト 🎤 Official Music Video (very long title that goes on and on)', ai: true, tune: -23, cov: 61, notes: song(320) };
const s = S.encode(g), d = S.decode(s);
ok('文字にできる', typeof s === 'string' && /^[A-Za-z0-9_-]+$/.test(s), s.length + ' 字（320 本）');
ok('もどせる', !!d && d.id === g.id && d.ai === true && d.tune === -23 && d.cov === 61 && d.notes.length === 320);
ok('題は 60 バイトまで・字のとちゅうで切れない', d.title.length > 5 && g.title.indexOf(d.title) === 0, d.title);
let worst = 0, same = true;
d.notes.forEach(function (x, i) { worst = Math.max(worst, Math.abs(x.t0 - g.notes[i].t0), Math.abs(x.t1 - g.notes[i].t1)); if (x.m !== g.notes[i].m) same = false; });
ok('時間のずれは 0.03 秒より小さい・高さは同じ', worst < 0.03 && same, 'いちばん大きいずれ ' + worst.toFixed(3) + ' 秒');
ok('1 本あたり 5 字より少ない', s.length / 320 < 5, (s.length / 320).toFixed(2) + ' 字/本');
const big = S.encode({ id: 'aaaaaaaaaa1', title: '', notes: song(600) });
ok('600 本でも 2900 字より短い（QR に入る）', big.length < 2900, big.length + ' 字');
ok('こわれた文字は null', S.decode('') === null && S.decode('!!!!') === null && S.decode(s.slice(0, 30)) !== undefined && S.decode('AAAA') === null);
ok('とちゅうで切れた文字でも落ちない', (function () { try { for (let k = 1; k < s.length; k += 37) S.decode(s.slice(0, k)); return true; } catch (e) { return false; } })());
ok('版がちがうと null', S.decode('C' + s.slice(1)) === null);
ok('動画の番号がおかしいと作らない', S.encode({ id: 'short', notes: g.notes }) === null && S.encode({ id: g.id, notes: [] }) === null);
const ov = S.decode(S.encode({ id: g.id, notes: [{ t0: 1, t1: 2, m: 60 }, { t0: 1.9, t1: 2.5, m: 62 }, { t0: 2.5, t1: 2.505, m: 20 }] }));
ok('重なったバー・短すぎるバーも読める形になる', ov && ov.notes[1].t0 >= ov.notes[0].t1 && ov.notes[2].t1 > ov.notes[2].t0);
console.log(ng ? 'NG ' + ng : 'ALL OK');
process.exit(ng ? 1 : 0);
