// node tools/tabtest_run.js "<ai_app_test.html の hash>" [プロフィールのフォルダ]
// 本物の Chrome（画面あり）で ai_app_test.html#…&tab を開き、GO ボタンを「本物のクリック」（CDP）で押して、[AITEST] の行を出す。
// 「このタブを共有」の窓は --auto-accept-this-tab-capture で自動で通す。先に PORT=5599 node tools/serve.js と wavserve を立てておく。
const { spawn } = require('child_process');
const path = require('path'), os = require('os'), http = require('http');
const hash = process.argv[2], prof = process.argv[3] || path.join(os.tmpdir(), 'ut-tabtest');
const PORT = 9377, url = 'http://localhost:5599/tools/ai_app_test.html#' + hash;
const c = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', ['--user-data-dir=' + prof, '--remote-debugging-port=' + PORT, '--remote-allow-origins=*', '--no-first-run', '--no-default-browser-check',
  '--auto-accept-this-tab-capture', '--autoplay-policy=no-user-gesture-required', '--window-size=900,700',
  '--disable-features=LocalNetworkAccessChecks,PrivateNetworkAccessSendPreflights,PrivateNetworkAccessRespectPreflightResults', url]);
const timer = setTimeout(function () { console.log('時間切れ'); c.kill(); process.exit(1); }, 9 * 60 * 1000);
function get(u) { return new Promise(function (res, rej) { http.get(u, function (r) { let b = ''; r.on('data', function (d) { b += d; }); r.on('end', function () { res(b); }); }).on('error', rej); }); }
(async function () {
  let tab = null;
  for (let i = 0; i < 40 && !tab; i++) { await new Promise(function (r) { setTimeout(r, 500); }); try { tab = JSON.parse(await get('http://127.0.0.1:' + PORT + '/json')).filter(function (t) { return t.type === 'page' && /ai_app_test/.test(t.url); })[0]; } catch (e) {} }
  if (!tab) { console.log('Chrome につながらない'); c.kill(); process.exit(1); }
  const ws = new WebSocket(tab.webSocketDebuggerUrl);
  let id = 0, clicked = false;
  const send = function (method, params) { ws.send(JSON.stringify({ id: ++id, method: method, params: params || {} })); };
  ws.onopen = function () { send('Runtime.enable'); send('Page.enable'); send('Page.reload'); };   // 読みなおして、はじめの行から受けとる
  ws.onmessage = function (ev) {
    const m = JSON.parse(ev.data);
    if (m.method !== 'Runtime.consoleAPICalled') return;
    const s = m.params.args.map(function (a) { return a.value; }).join(' ');
    if (!/\[AITEST\]/.test(s)) return;
    console.log(s.replace('[AITEST] ', ''));
    if (/GO を押して/.test(s) && !clicked) {
      clicked = true;
      setTimeout(function () { ['mousePressed', 'mouseReleased'].forEach(function (t) { send('Input.dispatchMouseEvent', { type: t, x: 80, y: 60, button: 'left', clickCount: 1 }); }); }, 500);
    }
    if (/\[DONE\]/.test(s)) { clearTimeout(timer); c.kill(); process.exit(0); }
  };
})();
