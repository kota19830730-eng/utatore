// アイコンを作る（v0.5〜）: node tools/mkicon2.js → assets/icon-512.png, icon-192.png
// tools/icon.html を headless Chrome で撮る（字の形を使うので、前の mkicon.js のような手描きではない）。
const { execFileSync } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');
const page = 'file:///' + path.resolve(__dirname, 'icon.html').replace(/\\/g, '/');
[[512, '1'], [192, '0.375']].forEach(function (a) {
  const out = path.resolve(__dirname, '..', 'assets', 'icon-' + a[0] + '.png');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ui-'));
  execFileSync('C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', '--disable-gpu', '--user-data-dir=' + tmp, '--virtual-time-budget=8000', '--force-device-scale-factor=' + a[1], '--window-size=512,512', '--hide-scrollbars', '--screenshot=' + out, page], { stdio: 'ignore' });
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) {}
  console.log('ok ' + out);
});
