// node tools/pc_learn_run.js <YouTube の動画の番号> [プロフィールのフォルダ] [待つ秒]
// 本物の Chrome（画面あり）でアプリ（localhost:5599）を開き、パソコンの「ガイドバーを作る（動画の音を直接聞く）」を
// 本物のクリック（CDP）で押して、結果の画面まで通す。タブの共有の窓は --auto-accept-this-tab-capture で自動。
// 先に PORT=5599 node tools/serve.js。AI はそのプロフィールに入れておく（tools/ai_app_test.html#auto を 1 回）。
const { spawn } = require('child_process');
const path = require('path'), os = require('os'), http = require('http');
const vid = process.argv[2], prof = process.argv[3] || path.join(os.tmpdir(), 'ut-tabtest'), WAIT = +(process.argv[4] || 240);
const PORT = 9378, url = 'http://localhost:5599/index.html';
const c = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', ['--user-data-dir=' + prof, '--remote-debugging-port=' + PORT, '--remote-allow-origins=*', '--no-first-run', '--no-default-browser-check',
  '--auto-accept-this-tab-capture', '--autoplay-policy=no-user-gesture-required', '--window-size=700,1000', url]);
function get(u) { return new Promise(function (res, rej) { http.get(u, function (r) { let b = ''; r.on('data', function (d) { b += d; }); r.on('end', function () { res(b); }); }).on('error', rej); }); }
const sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
(async function () {
  let tab = null;
  for (let i = 0; i < 40 && !tab; i++) { await sleep(500); try { tab = JSON.parse(await get('http://127.0.0.1:' + PORT + '/json')).filter(function (t) { return t.type === 'page' && /localhost:5599/.test(t.url); })[0]; } catch (e) {} }
  if (!tab) { console.log('Chrome につながらない'); c.kill(); process.exit(1); }
  const ws = new WebSocket(tab.webSocketDebuggerUrl);
  let id = 0; const wait = {};
  const send = function (method, params) { return new Promise(function (res) { const k = ++id; wait[k] = res; ws.send(JSON.stringify({ id: k, method: method, params: params || {} })); }); };
  const ev = async function (expr) { const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); return r.result && r.result.result ? r.result.result.value : undefined; };
  ws.onmessage = function (e) { const m = JSON.parse(e.data); if (m.id && wait[m.id]) { wait[m.id](m); delete wait[m.id]; } };
  await new Promise(function (r) { ws.onopen = r; });
  // 前の版の Service Worker とキャッシュを消してから読みなおす（AI の箱は残す）
  await ev("(async()=>{const rs=await navigator.serviceWorker.getRegistrations();for(const r of rs)await r.unregister();for(const k of await caches.keys())if(k!=='utatore-ai-v1')await caches.delete(k);return 1})()");
  await send('Page.reload', { ignoreCache: true }); await sleep(2500);
  console.log('版 ' + await ev("document.getElementById('verTxt').textContent") + '・AI ' + await ev('UTAi.status()') + '・パソコン扱い ' + await ev('UTApp.canTab'));
  await ev("document.getElementById('btnSrcYt').click(); document.getElementById('ytUrl').value='https://youtu.be/" + vid + "'; 1");
  await sleep(500);
  console.log('ボタン「' + await ev("document.getElementById('btnYtLearn').textContent") + '」');
  const box = await ev("(()=>{const r=document.getElementById('btnYtLearn').getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()");
  for (const t of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type: t, x: box[0], y: box[1], button: 'left', clickCount: 1 });
  let last = '';
  for (let i = 0; i < WAIT; i++) {
    await sleep(1000);
    const s = await ev("UTApp.screen()+'｜'+document.getElementById('songState').textContent+'｜'+document.getElementById('songPct').textContent+document.getElementById('songUnit').textContent+'｜'+(document.getElementById('ytErr').hidden?'':document.getElementById('ytErr').textContent)");
    if (s !== last && (i % 5 === 0 || s.split('｜').slice(0, 2).join() !== last.split('｜').slice(0, 2).join())) console.log(i + '秒 ' + s);
    last = s;
    if (/^out/.test(s) || /^yt/.test(s) && i > 3) break;
  }
  console.log('結果の行：' + await ev("[].map.call(document.querySelectorAll('#outRows .sres__row'),r=>r.textContent).join(' ／ ')"));
  console.log('見出し：' + await ev("document.getElementById('outHead').textContent+'・'+document.getElementById('outRate').textContent") + '・送るボタン：' + await ev("document.getElementById('btnOutExtra').hidden?'なし':document.getElementById('btnOutExtra').textContent"));
  console.log('UTAiLast ' + JSON.stringify(await ev('window.UTAiLast||null')));
  // 送る画面まで
  if (await ev("!document.getElementById('btnOutExtra').hidden")) {
    await ev("document.getElementById('btnOutExtra').click();1"); await sleep(300);
    const u = await ev("document.getElementById('sendUrl').value");
    console.log('送る画面 ' + await ev('UTApp.screen()') + '・リンク ' + u.length + ' 字');
    console.log('LINK ' + u);
  }
  c.kill(); process.exit(0);
})();
