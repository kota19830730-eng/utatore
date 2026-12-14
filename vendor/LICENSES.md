# うたトレが使っているほかの人の部品

## ONNX Runtime Web 1.31.1（`vendor/ort/`）
AI のモデルをブラウザの中で動かす部品。MIT License, Copyright (c) Microsoft Corporation（全文は `vendor/ort/LICENSE`）。

## RMVPE（ガイドバーを作る AI のモデル）
曲から歌声の高さを取り出す学習ずみモデル。アプリには入れず、はじめて使うときに端末へ取ってくる。

- 取ってくる所：https://huggingface.co/Scicom-intl/rmvpe-onnx （`rmvpe.onnx`・版 df25b8a1296f183d0bd8ddabeb616f0dcbf26d54）
- 重み：RVC-Project の `rmvpe.pt`。MIT License, Copyright (c) 2023 liujing04, 源文雨, Ftps
- もとの研究とコード：Wei ほか「RMVPE: A Robust Model for Vocal Pitch Estimation in Polyphonic Music」（Interspeech 2023）、https://github.com/Dream-High/RMVPE （Apache License 2.0）
- ONNX への書き出し：Scicom

MIT License の本文（RMVPE の重み）：

    Permission is hereby granted, free of charge, to any person obtaining a copy
    of this software and associated documentation files (the "Software"), to deal
    in the Software without restriction, including without limitation the rights
    to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
    copies of the Software, and to permit persons to whom the Software is
    furnished to do so, subject to the following conditions:

    The above copyright notice and this permission notice shall be included in all
    copies or substantial portions of the Software.

    THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
    IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
    FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
    AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
    LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
    OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
    SOFTWARE.


## QR Code Generator for JavaScript（qrcode-generator 2.0.4）

- 置き場所：`vendor/qr/qrcode.js`（npm の `qrcode-generator` 2.0.4 の `dist/qrcode.js` をそのまま）
- 使い道：ガイドバーをスマホへ送る画面の QR コード（`js/share.js` の UTQr）。通信はしない。
- Copyright (c) 2009 Kazuhiko Arase ・ MIT License（http://www.opensource.org/licenses/mit-license.php）・ https://github.com/kazuhikoarase/qrcode-generator
- 「QR コード」は株式会社デンソーウェーブの登録商標です。
- MIT License の本文は、上の RMVPE の重みの所と同じ。
