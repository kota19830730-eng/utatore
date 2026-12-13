// ブラウザと同じ onnxruntime-web（WebAssembly）で、RMVPE の速さとメモリを測る
// node web_speed.js <rmvpe.onnx> [threads=1]
const fs = require('fs');
const ort = require('onnxruntime-web');
const modelPath = process.argv[2], TH = +(process.argv[3] || 1);
ort.env.wasm.numThreads = TH;
ort.env.wasm.simd = true;
function mb(x) { return (x / 1e6).toFixed(0) + 'MB'; }
(async function () {
  const t0 = Date.now();
  const buf = fs.readFileSync(modelPath);
  const sess = await ort.InferenceSession.create(new Uint8Array(buf.buffer, buf.byteOffset, buf.length), { executionProviders: ['wasm'] });
  console.log('読みこみ ' + ((Date.now() - t0) / 1000).toFixed(1) + '秒  メモリ ' + mb(process.memoryUsage().rss) + '  threads ' + TH);
  for (const sec of [2, 5, 10]) {
    const n = 16000 * sec, x = new Float32Array(n);
    for (let i = 0; i < n; i++) x[i] = 0.3 * Math.sin(2 * Math.PI * 220 * i / 16000) + 0.05 * (Math.random() - 0.5);
    const c0 = Date.now();
    const r = await sess.run({ audio: new ort.Tensor('float32', x, [1, n]) });
    const dt = (Date.now() - c0) / 1000;
    console.log(sec + '秒の音 → 計算 ' + dt.toFixed(2) + '秒（曲の長さの ' + (dt / sec * 100).toFixed(0) + '%）  出力 ' + r.salience.dims + '  メモリ ' + mb(process.memoryUsage().rss));
  }
})().catch(function (e) { console.error(e); process.exit(1); });
