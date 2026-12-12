// コンソールの エラーを 見る: node tools/dbg.js "<hash>" [budget ms]
const { spawnSync } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');
const hash = process.argv[2] || '', budget = process.argv[3] || '6000';
const page = 'file:///' + path.resolve(__dirname, '..', 'index.html').replace(/\\/g, '/') + (hash ? '#' + hash : '');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ut-'));
const r = spawnSync('C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', '--disable-gpu', '--user-data-dir=' + tmp, '--enable-logging=stderr', '--v=0', '--virtual-time-budget=' + budget, '--window-size=520,1000', '--dump-dom', page], { encoding: 'utf8', maxBuffer: 1 << 26 });
try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) {}
const lines = (r.stderr || '').split('\n').filter(function (l) { return /CONSOLE|Uncaught|Error/.test(l); });
console.log(lines.length ? lines.slice(0, 20).join('\n') : 'コンソールの エラー なし');
const m = (r.stdout || '').match(/data-ut="[^"]*"/);
console.log(m ? m[0] : '');
