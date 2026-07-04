*言語: [English](README.md) · **日本語***

# even-g2-obsidian

> Even Realities G2 スマートグラスで Obsidian vault を閲覧・編集。さらに PC の Obsidian で入力した内容を、IME の未確定文字列ごとリアルタイムでグラスにミラーリング。

## 特長

- 📖 **G2 上の vault ブラウザ** — 最近編集したノート、フォルダツリー、ページ送りできる Markdown ビューアを G2 のディスプレイに表示。
- ⌨️ **キー入力で完結する操作** — アプリをアクティブにすると、スクロール・ノートを開く・編集・楽観ロック付き保存・新規ノート作成まで、すべてキー入力(スマホコンパニオンまたはエミュレータ)で操作できます。
- 🪞 **Obsidian のライブミラーリング** — 同梱の Obsidian プラグインが、アクティブなエディタの本文・カーソル位置・*IME の未確定文字列*を、PC で入力中そのままグラスへストリーミング。
- 🇯🇵 **日本語 IME 対応** — かな入力と候補変換が、G2 上のエディタでもミラー経由でも動作します。

## 全体構成

```text
┌─────────────────────────── PC ────────────────────────────┐
│  Obsidian + Even G2 Mirror プラグイン                       │
│      │ リレー (ws /ws/obsidian-input)  直結 (ws :8789)      │
│      ▼                                      │              │
│  obsidian-editor server ──── 読み書き ──────┼── vault .md   │
│  (Express + ws, REST API)                   │              │
└──────────│──────────────────────────────────│──────────────┘
           │ HTTP API + ws /ws/mirror         │
           ▼                                  ▼
      Even G2 グラス  ←  obsidian-editor client (Even Hub アプリ)
```

| コンポーネント | ディレクトリ | 役割 |
|---|---|---|
| クライアント | `obsidian-editor/client/` | G2 上で動く Even Hub web アプリ(RECENT / TREE / VIEW / EDIT の4モード) |
| サーバー | `obsidian-editor/server/` | vault の HTTP API + WebSocket ミラーリレー |
| プラグイン | `obsidian-mirror-plugin/` | アクティブエディタを G2 へミラーする Obsidian プラグイン |

## 必要なもの

| ツール | 用途 |
|---|---|
| Node.js 20+ | 全コンポーネントのビルド・実行 |
| Even Realities G2 + Even アプリ | グラス上でクライアントを実行 |
| Obsidian (デスクトップ版) | vault + ミラープラグイン |

## クイックスタート

一番簡単なのはガイド付きセットアップです。接続プロファイル(`localhost` / `lan` /
`tailscale` / `cloudflare-warp`(Cloudflare WARP / Zero Trust の非公開ネットワーク))
に合わせて、git-ignore されるローカル設定ファイル(`server/.env`、`client/app.json`)を
生成します:

```bash
npm run setup            # 対話式
```

あるいは [`SETUP.md`](SETUP.md) を AI コーディングエージェントに渡せば、クローンを
自動で構成させられます。以下の手動手順は同じことを手作業で行うものです。

### 1. vault API サーバーを起動する

```bash
cd obsidian-editor/server
npm install
cp .env.example .env        # OBSIDIAN_VAULT_ROOT に vault のパスを設定
npm run build && npm start
```

API リファレンスと systemd / Tailscale でのデプロイ例は [`obsidian-editor/server/README.md`](obsidian-editor/server/README.md) を参照してください。

### 2. G2 クライアントを設定してパックする

```bash
cd obsidian-editor/client
npm install
cp app.json.example app.json   # network whitelist を自分のサーバー origin に書き換える
npm run pack                   # Even Hub パッケージを生成
```

`app.json` の whitelist には、クライアントが通信するすべての origin(vault API、直結ミラーを使う場合はその URL も)を記載する必要があります。`app.json` は git-ignore されているため、あなたのホスト名や IP がリポジトリに入ることはありません。

パックしたアプリを Even Hub から導入して G2 で開き、スマホ側の設定フォームで vault API の `baseUrl`(任意で Bearer token / `mirrorUrl` も)を保存してください。

グラスがまだ手元にない場合は、Windows でエミュレータを起動できます:

```powershell
obsidian-editor/start-emulator.cmd            # 既定は http://localhost:8788
./obsidian-editor/start-emulator.ps1 -BaseUrl "http://your-server-host:8788"
```

(任意: `start-emulator.local.ps1.example` を `start-emulator.local.ps1` にコピーすると、自分用の既定 `-BaseUrl` を永続化できます。このファイルは git-ignore されます。)

### 3. Obsidian ミラープラグインを導入する

```bash
cd obsidian-mirror-plugin
npm install && npm run build
cd ..
node scripts/install-plugin.mjs "<vaultのパス>"
```

その後 Obsidian で **設定 → コミュニティプラグイン → 「Even G2 Mirror」を有効化**し、プラグイン設定で **Enabled** をオンにします。ミラーリングは2モードあり、併用も可能です:

- **リレー** — `Server URL` に obsidian-editor サーバーを設定(例: `ws://your-server-host:8788`)。`/ws/obsidian-input` はプラグインが自動で付加します。
- **直結** — `Direct listen port` を既定の `8789` のままにし、G2 クライアントの `mirrorUrl` に `ws://<PCのIP>:8789` を設定。OS のファイアウォールでこのポートの受信を許可してください。

スクリプトを使わない場合は、`obsidian-mirror-plugin/manifest.json` と `main.js` を `<vault>/.obsidian/plugins/even-g2-mirror/` に手動コピーしてください。

## 設定ファイル

環境固有の値はすべて git-ignore されたローカルファイルに置く設計です。個人的なホスト名・IP・パスをコミットする必要はありません:

| ファイル (git-ignored) | テンプレート | 設定内容 |
|---|---|---|
| `obsidian-editor/server/.env` | `.env.example` | `PORT`、`OBSIDIAN_VAULT_ROOT`、任意の `VAULT_API_TOKEN` |
| `obsidian-editor/client/app.json` | `app.json.example` | Even Hub マニフェスト(network whitelist 含む) |
| `obsidian-editor/start-emulator.local.ps1` | `start-emulator.local.ps1.example` | エミュレータの既定 `-BaseUrl` |
| Obsidian プラグイン設定 | — | Obsidian が vault 内に保存(このリポジトリには入らない) |
| G2 クライアント設定 | — | スマホ設定フォームで入力(localStorage 保存) |

## G2 での操作方法

モード: **RECENT**(最近編集したノート) → **TREE**(フォルダブラウザ) → **VIEW**(ページ送り Markdown ビューア) → **EDIT**。

| キー | EDIT 以外 | EDIT 中 |
|---|---|---|
| `↑` / `↓` | リスト / ページのスクロール | G2 表示行単位のカーソル移動 |
| `Enter` | 開く / 決定 | 改行 |
| `Esc` | 戻る | EDIT 終了(未保存なら確認) |
| `Ctrl+S` | — | 保存(`baseMtime` による楽観ロック) |
| `Ctrl+N` | 新規 `.md` ノート作成 | — |
| `Ctrl+Space` | — | かな IME 切り替え |
| IME: `Space` / `1`〜`9` / `Enter` / `F10` / `Esc` | — | 変換 / 候補選択 / 確定 / 無変換確定 / キャンセル |

ミラープラグインが有効な間は、PC の Obsidian で入力した内容が — IME で確定する前の文字列も含めて — 即座に G2 に表示されます。

## 開発

```bash
# client
cd obsidian-editor/client && npm install && npm test && npm run build

# server
cd obsidian-editor/server && npm install && npm test && npm run build

# plugin
cd obsidian-mirror-plugin && npm install && npm test && npm run build
```

## ファイル構成

```text
.
├── obsidian-editor/
│   ├── client/                 # Even Hub web アプリ (G2 UI)
│   ├── server/                 # vault HTTP API + ミラーリレー
│   ├── start-emulator.cmd/.ps1 # Windows 開発ランチャー (Vite + EvenHub シミュレータ)
│   └── start-emulator.local.ps1.example
├── obsidian-mirror-plugin/     # Obsidian プラグイン (リレー + 直結ハブ)
├── scripts/setup.mjs           # ガイド付き設定生成 (npm run setup)
├── scripts/install-plugin.mjs  # プラグインを vault にコピー
├── SETUP.md                    # セットアップ手順(エージェント/手動)
├── LICENSE
└── README.md / README.ja.md
```

## ライセンス

MIT © hiraghi — [LICENSE](LICENSE) を参照。
