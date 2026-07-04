# obsidian-editor

Even Realities G2 で Obsidian vault の Markdown ノートを閲覧・編集するアプリ本体です。
G2 の画面には RECENT / TREE / VIEW / EDIT の各モードを表示し、スマホの WebView(または
エミュレータ)からキー入力で操作します。閲覧・編集できるのは `.md` ファイルのみで、
それ以外のファイルは一覧に表示されず、開こうとしても無視されます。

全体像・接続プロファイル(`localhost` / `lan` / `tailscale` / `cloudflare-warp`)・
セットアップ手順はリポジトリルートを参照してください:

- [README](../README.md) / [README.ja](../README.ja.md)
- ガイド付きセットアップ: ルートで `npm run setup`(または [`SETUP.md`](../SETUP.md) を
  AI エージェントに渡す)

## 構成

- `client/` … Even Hub web app。G2 側は RECENT / TREE / VIEW / EDIT を表示し、スマホ
  WebView は「設定フォーム + `<textarea>` 編集」を担当します。
- `server/` … vault API(HTTP API + WebSocket ミラーリレー)。API リファレンスと
  systemd / Tailscale でのデプロイ例は [`server/README.md`](server/README.md) を参照。

`app.json`(Even Hub マニフェスト)と `server/.env` は環境依存値を含むため git-ignore され
ています。それぞれ `app.json.example` / `.env.example` から生成します(`npm run setup` が
自動で行います)。

## 実機 G2 での操作

スマホ側の設定フォームで vault API の `baseUrl`(任意で Bearer token・直結ミラー用の
`mirrorUrl`)を保存すると、G2 に RECENT / TREE / VIEW が表示されます。VIEW でノートを開き
EDIT に入ると、スマホの `<textarea>` 入力と日本語 IME の未確定文字列が G2 にミラーされます。

- `Ctrl+S` … `baseMtime` による楽観ロック付きで保存
- `Esc` / G2 のダブルタップ … 未保存時は確認のうえ EDIT を離脱
- `Ctrl+N`(または New file)… 新規 `.md` ノートを作成

キー割り当ての一覧はルート README の「G2 での操作方法」を参照してください。

## エミュレータ(実機がない場合の開発用)

Windows では `start-emulator.cmd` をダブルクリックすると、Vite dev server と EvenHub
シミュレータをまとめて起動できます。

```powershell
obsidian-editor/start-emulator.cmd            # 既定は http://localhost:8788
./obsidian-editor/start-emulator.ps1 -BaseUrl "http://your-server-host:8788"
```

既定の接続先を固定したい場合は `start-emulator.local.ps1.example` を
`start-emulator.local.ps1`(git-ignore)にコピーし、`$BaseUrl` を設定します。

手動で起動する場合:

```powershell
cd client
npm install
npm run dev -- --host 127.0.0.1 --port 5174
npx evenhub-simulator "http://127.0.0.1:5174/?baseUrl=http%3A%2F%2Flocalhost%3A8788"
```

## 開発

```powershell
cd client && npm install && npm test && npm run build   # クライアント
cd ../server && npm install && npm test && npm run build # サーバー
```
