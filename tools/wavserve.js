// 検査用：曲のフォルダを CORS つきで配る。node wavserve.js <フォルダ> <port>
const http = require('http'), fs = require('fs'), path = require('path');
const dir = process.argv[2], port = +process.argv[3] || 5600;
http.createServer(function (req, res) {
  const f = path.join(dir, decodeURIComponent(req.url.split('?')[0]).replace(/\.\./g, ''));
  fs.readFile(f, function (err, b) {
    if (err) { res.writeHead(404, { 'Access-Control-Allow-Origin': '*' }); res.end(); return; }
    res.writeHead(200, { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/octet-stream' });
    res.end(b);
  });
}).listen(port, '127.0.0.1', function () { console.log('wavserve ' + port); });
