// node tools/test_train.js：安定感とリズムの計算の検査
const T = require('../js/train.js');
let bad = 0;
function ok(name, cond, info) { if (!cond) bad++; console.log((cond ? 'ok  ' : 'NG  ') + name + (info ? '  ' + info : '')); }
function pts(fn, ms) { const a = []; for (let t = 0; t <= ms; t += 40) a.push({ t: t, c: fn(t) }); return a; }

// まっすぐな声：ゆれ 0
let r = T.steady(pts(function () { return 5; }, 8000));
ok('まっすぐ', r.wobble < 0.01 && Math.abs(r.drift) < 0.01 && r.ms === 8000, JSON.stringify(r));
// ±20セントのゆれ（sin）：標準偏差は 20/√2 ≒ 14.1
r = T.steady(pts(function (t) { return 20 * Math.sin(t / 1000 * 2 * Math.PI * 5.1); }, 8000));
ok('sin ±20 → 約14', Math.abs(r.wobble - 14.1) < 0.6 && Math.abs(r.drift) < 3, r.wobble.toFixed(2) + ' drift ' + r.drift.toFixed(2));
// だんだん下がる（8秒で −40）：ゆれは 0、drift −40
r = T.steady(pts(function (t) { return -40 * t / 8000; }, 8000));
ok('下がるだけ', r.wobble < 0.01 && Math.abs(r.drift + 40) < 0.01, r.drift.toFixed(2));
// とちゅうで声が切れても数えられる
const p2 = pts(function (t) { return t > 3000 && t < 3400 ? null : 10 * Math.sin(t / 90); }, 6000);
r = T.steady(p2);
ok('切れ目あり', r.wobble > 5 && r.wobble < 9 && r.ms === 6000, r.wobble.toFixed(2));
ok('点が少ない', T.steady([{ t: 0, c: 1 }]).wobble === null);

// リズム
const iv = 600;
let taps = []; for (let k = 0; k < 16; k++) taps.push({ k: k, off: -20 });
let q = T.rhythm(16, taps, iv);
ok('いつも20ms早い', q.hit === 16 && Math.abs(q.mean + 20) < 1e-9 && q.sd < 1e-9 && q.good === 16);
taps = []; for (let k = 0; k < 16; k++) taps.push({ k: k, off: k % 2 ? 50 : -50 });
q = T.rhythm(16, taps, iv);
ok('±50 こうご', Math.abs(q.mean) < 1e-9 && Math.abs(q.sd - 50) < 1e-9);
taps = [{ k: 0, off: 10 }, { k: 0, off: -200 }, { k: 3, off: 90 }, { k: 20, off: 0 }, { k: 5, off: 400 }];
q = T.rhythm(16, taps, iv);
ok('重ね打ち・はんい外', q.hit === 2 && q.miss === 14 && q.good === 1 && Math.abs(q.mean - 50) < 1e-9, JSON.stringify(q));
ok('タップなし', T.rhythm(16, [], iv).sd === null);

console.log(bad ? 'NG ' + bad : 'ALL OK');
process.exit(bad ? 1 : 0);
