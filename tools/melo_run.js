// 本物の Chrome で通す：01 メロディ。node tools/melo_run.js <hash（sim=melo:ok など）> <曲id|demo> <幅> <高さ> <出力の頭> [撮る秒,…]
const { spawn } = require('child_process'), http = require('http'), fs = require('fs'), path = require('path'), os = require('os');
const [, , hash, id, w, h, out, secs] = process.argv, prof = fs.mkdtempSync(path.join(os.tmpdir(), 'ut-')), port = 9400 + Math.floor(Math.random() * 400);
const ch = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', '--user-data-dir=' + prof, '--remote-debugging-port=' + port, '--remote-allow-origins=*', '--autoplay-policy=no-user-gesture-required', '--hide-scrollbars', '--mute-audio', 'file:///' + path.join(__dirname, '..', 'index.html').replace(/\\/g, '/') + '#' + hash]);
const sl = ms => new Promise(r => setTimeout(r, ms)), get = u => new Promise((a, b) => http.get(u, r => { let s = ''; r.on('data', d => s += d); r.on('end', () => a(s)); }).on('error', b));
(async () => {
  let tab; for (let i = 0; i < 40 && !tab; i++) { await sl(300); try { tab = JSON.parse(await get('http://127.0.0.1:' + port + '/json')).find(t => t.type === 'page'); } catch (e) {} }
  const ws = new WebSocket(tab.webSocketDebuggerUrl); let n = 0; const wt = {}; ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id) wt[m.id](m); else if (m.method === 'Runtime.exceptionThrown') console.log('ERR', m.params.exceptionDetails.exception.description); }; await new Promise(r => ws.onopen = r);
  const send = (method, params) => new Promise(r => { wt[++n] = r; ws.send(JSON.stringify({ id: n, method, params: params || {} })); }), ev = async x => (await send('Runtime.evaluate', { expression: x, returnByValue: true })).result.result.value;
  const shot = async k => { const r = await send('Page.captureScreenshot'); fs.writeFileSync(out + k + '.png', Buffer.from(r.result.data, 'base64')); };
  await send('Runtime.enable'); await send('Emulation.setDeviceMetricsOverride', { width: +w, height: +h, deviceScaleFactor: 1, mobile: true }); await sl(1500); await shot('_home'); await ev("document.getElementById('btnMelo').click()"); await sl(300); await shot('_list');
  if (process.env.THRU) await ev("document.querySelector('[data-v=thru]').click()");
  await ev(id === 'demo' ? "document.getElementById('mBtnDemo').click()" : "document.querySelector('[data-id=" + id + "]').click()");
  const t0 = Date.now(); for (const s of (secs || '').split(',').filter(Boolean)) { await sl(Math.max(0, +s * 1000 - (Date.now() - t0))); await shot('_' + s); }
  for (let i = 0; i < 300 && !(await ev('!!window.UTResult')); i++) await sl(500);
  await sl(300); console.log(hash, id, JSON.stringify(await ev('window.UTResult')), 'はみだし', await ev('document.documentElement.scrollWidth>innerWidth')); await shot('_res'); ch.kill(); process.exit(0);
})();
