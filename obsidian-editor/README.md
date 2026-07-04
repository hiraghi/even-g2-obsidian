# obsidian-editor

Even G2 で Obsidian vault の `.md` を閲覧・編集するテキストエディタ。全体像とセットアップ手順はリポジトリルートの [README](../README.md) / [README.ja](../README.ja.md) を参照。

## 構成

- `client/` … Even Hub web app(G2 は RECENT / TREE / VIEW / EDIT の表示、スマホ WebView は設定 + textarea 編集)
- `server/` … vault API(HTTP API + WebSocket ミラーリレー)。デプロイ例は [`server/README.md`](server/README.md)

## emulator launcher

Windows では以下をダブルクリックすると、Vite dev server と EvenHub シミュレータを起動できます。

```text
obsidian-editor/start-emulator.cmd
```

既定の vault API 接続先は `http://localhost:8788` です。引数、または git-ignore される `start-emulator.local.ps1`(`start-emulator.local.ps1.example` をコピー)で変更できます:

```powershell
./start-emulator.ps1 -BaseUrl "http://your-server-host:8788"
```

## client

```powershell
cd client
npm install
npm run dev -- --host 127.0.0.1 --port 5174
npx evenhub-simulator "http://127.0.0.1:5174/?baseUrl=http%3A%2F%2Flocalhost%3A8788"
```

スマホ側フォームで vault API の `baseUrl` と任意の Bearer token を保存すると、G2 側に recent/tree/file view が表示される。未設定時の既定値は `http://localhost:8788`。

VIEW で tap すると EDIT モードに入り、スマホの `<textarea>` 入力と日本語 IME の未確定文字列を G2 にミラーする。`Ctrl+S` は `baseMtime` 楽観ロック付きで保存、`Esc` / G2 double-tap は未保存時に確認して破棄、`Ctrl+N` または New file で新規 `.md` を作成できる。
