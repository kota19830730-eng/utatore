// 画面を 撮る: node tools/shot.js <hash> <out.png> [w h] [budget ms]
// 例: node tools/shot.js "sim=hold:-2&fresh" low.png 412 915 6000
const { execFileSync } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');
const hash = process.argv[2] || '', out = path.resolve(process.argv[3] || 'shot.png');
const w = process.argv[4] || '412', h = process.argv[5] || '915', budget = process.argv[6] || '6000';
const page = 'file:///' + path.resolve(__dirname, '..', 'index.html').replace(/\\/g, '/') + (hash ? '#' + hash : '');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ut-'));
execFileSync('C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', '--disable-gpu', '--user-data-dir=' + tmp, '--autoplay-policy=no-user-gesture-required', '--virtual-time-budget=' + budget, '--window-size=' + w + ',' + h, '--hide-scrollbars', '--screenshot=' + out, page], { stdio: 'ignore' });
try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) {}
console.log('ok ' + out);
