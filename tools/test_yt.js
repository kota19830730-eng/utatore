// node tools/test_yt.js：YouTube のリンクの読み取りの検査
const Y = require('../js/ytlink.js');
let bad = 0;
function ok(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want), cond = g === w;
  if (!cond) bad++;
  console.log((cond ? 'ok  ' : 'NG  ') + name + (cond ? '' : '  got ' + g + ' want ' + w));
}
const V = 'dQw4w9WgXcQ', A = { id: V, t: 0 };
ok('watch', Y.parse('https://www.youtube.com/watch?v=' + V), A);
ok('watch + ほかの印', Y.parse('https://www.youtube.com/watch?feature=share&v=' + V + '&list=PLabc'), A);
ok('youtu.be + si', Y.parse('https://youtu.be/' + V + '?si=AbCdEf123'), A);
ok('スマホ用 m.', Y.parse('https://m.youtube.com/watch?v=' + V), A);
ok('music.', Y.parse('https://music.youtube.com/watch?v=' + V + '&si=x'), A);
ok('shorts', Y.parse('https://www.youtube.com/shorts/' + V), A);
ok('embed', Y.parse('https://www.youtube.com/embed/' + V + '?rel=0'), A);
ok('live', Y.parse('https://www.youtube.com/live/' + V + '?si=zz'), A);
ok('共有の文', Y.parse('すきな曲 カラオケ https://youtu.be/' + V + '?si=abc をみて'), A);
ok('https なし', Y.parse('youtu.be/' + V), A);
ok('番号だけ', Y.parse(' ' + V + ' '), A);
ok('とちゅうから t=83', Y.parse('https://youtu.be/' + V + '?t=83'), { id: V, t: 83 });
ok('とちゅうから 1m23s', Y.parse('https://www.youtube.com/watch?v=' + V + '&t=1m23s'), { id: V, t: 83 });
ok('ほかのサイト', Y.parse('https://example.com/watch?v=' + V), null);
ok('にせの youtube', Y.parse('https://youtube.com.example.com/watch?v=' + V), null);
ok('番号が短い', Y.parse('https://youtu.be/abc'), null);
ok('チャンネルのページ', Y.parse('https://www.youtube.com/@someone'), null);
ok('から', Y.parse(''), null);
ok('ふつうの文', Y.parse('こんにちは'), null);
console.log(bad ? 'NG ' + bad : 'ALL OK');
process.exit(bad ? 1 : 0);
