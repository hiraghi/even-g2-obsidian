# Even G2 Mirror(Obsidian プラグイン)

PC の Obsidian でアクティブなエディタの本文・カーソル位置・**IME の未確定文字列**を、
Even Realities G2 にリアルタイムでミラーする Obsidian デスクトップ用プラグインです。

ミラー方法は2つあり、併用もできます:

- **リレー(relay)** … obsidian-editor サーバー経由で G2 クライアントへ転送。
- **直結(direct)** … プラグイン自身が立てる WebSocket サーバーに G2 クライアントが
  直接つなぐ(同一 LAN / WARP など IP 到達可能な環境向け)。

全体像・接続プロファイル・セットアップ手順はリポジトリルートの
[README.ja](../README.ja.md) / [`SETUP.md`](../SETUP.md) を参照してください。

## ビルド

```powershell
npm install
npm run build
```

`src/main.ts` を `main.js` にバンドルします(`ws` は同梱、`obsidian` と CodeMirror 系は
Obsidian ランタイムが提供)。

## Obsidian への導入

リポジトリルートのインストールスクリプトを使う方法:

```bash
node scripts/install-plugin.mjs "<vaultのパス>"
```

手動でコピーする場合は、以下2ファイルを vault のプラグインフォルダに置きます:

```text
<vault>/.obsidian/plugins/even-g2-mirror/manifest.json
<vault>/.obsidian/plugins/even-g2-mirror/main.js
```

その後、Obsidian の **設定 → コミュニティプラグイン** で `Even G2 Mirror` を有効化します
(必要なら制限モードを解除)。デスクトップ専用プラグインです。

## 設定

- **Enabled** … ミラーリングの ON/OFF(マスタースイッチ)。
- **Server URL** … リレー先(obsidian-editor サーバー)の WebSocket URL。例:
  `ws://your-server-host:8788`。`/ws/obsidian-input` はプラグインが自動で付加します。
  空欄にするとリレー転送を無効化します。
- **Direct listen port** … 直結用 WebSocket サーバーの待ち受けポート。既定は `8789`、
  `0` で直結を無効化します。

### 直結ミラーを使う場合

G2 クライアントの `mirrorUrl` 設定に `ws://<PCのIP>:8789` を指定します(`/ws/mirror` は
クライアントが自動で付加)。OS のファイアウォールで、このポートへのプライベートネットワーク
からの受信を許可してください。

### トークン認証を使う場合

vault API サーバーにトークンを設定しているときは、Server URL のクエリ文字列にトークンを
付けます。例: `ws://your-server-host:8788?token=<your-token>`。
