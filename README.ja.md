# Cyber Queen Bee — Live2D 2.5D Avatar Lab (日本語)

[English README (Main)](README.md)

Nano Banana 3 の透過PNG生成＆パーツ分解能力を活用し、10層のネイティブRGBA透過PNGパーツをフレームワーク不要の HTML5 Canvas 2.5D リギング＋スプリング物理＋Web Audio API で動かしたインタラクティブアバター Web アプリです。

<p align="center">
  <img src="assets/reference/nano_banana3_queen_bee_alpha.png" alt="サイバー女王蜂マスコット" width="320" />
</p>

## ライブデモ（GitHub Pages）

- **英語メインページ:** https://npulsar-droid.github.io/cyber-queen-bee/
- **日本語表示ダイレクトURL:** https://npulsar-droid.github.io/cyber-queen-bee/?lang=ja

（※ 右上HUDの `EN / JP` トグルからいつでも言語を切り替えられます）

## 主な機能

- **10層ネイティブRGBA透過PNGリグ**: 左右の半透明サイバー羽・胴体・空白顔つき頭部ベース・通常目／笑顔目・閉じ口／開き口・ゴールデン王冠・腕＆発光ネオンバナナ
- **2.5D マウス追従パララックス＋スプリング物理**: 階層ボーンによる立体的な視差追従、60fps羽ばたき、自動まばたき、浮遊・呼吸モーション
- **インタラクション（下部パネル / キーボード `1`–`4`, `C`）**:
  - `🗣️ おしゃべり: ON/OFF` (`1`) — Web Audio API シンセボイス連動リアルタイム口パク
  - `👑 うなずき / ドヤ顔リアクション` (`2`) — 二重うなずき＋笑顔目＋王冠スパークル演出
  - `🎵 ビート連動ダンス: ON/OFF` (`3`) — 124 BPM リズム連動バウンス＆放射状ネオンビジュアライザー
  - `🧩 パーツ分解表示: ON/OFF` (`4`) — 10層透過PNGを市松模様プレビュー付きカードへスムーズ展開＆復帰
  - `🔍 原画比較` (`C`) — 元の静止画とライブ2.5Dリグの並列比較

## ローカル実行

ビルド不要です。任意の静的HTTPサーバーで配信してブラウザで開くだけで動作します：

```bash
python3 -m http.server 8765
```
