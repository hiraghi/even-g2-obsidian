*Languages: **English** · [日本語](README.ja.md)*

# even-g2-obsidian

> Browse and edit your Obsidian vault on Even Realities G2 smart glasses — and mirror what you type in Obsidian to the glasses in real time, IME composition included.

## Features

- 📖 **Vault browser on G2** — recently edited notes, folder tree, and a paged Markdown viewer rendered on the G2 display.
- ⌨️ **Keyboard-driven editing** — activate the app and drive everything with key input (from the phone companion or the emulator): scroll, open, edit, save with optimistic locking, create new notes.
- 🪞 **Live Obsidian mirroring** — the bundled Obsidian plugin streams the active editor text, cursor position, and *uncommitted IME composition* to the glasses while you type on your PC.
- 🇯🇵 **Japanese IME support** — kana input with candidate conversion works both in the G2 editor and through the mirror.

## How it fits together

```text
┌─────────────────────────── PC ────────────────────────────┐
│  Obsidian + Even G2 Mirror plugin                          │
│      │ relay (ws /ws/obsidian-input)   direct (ws :8789)   │
│      ▼                                      │              │
│  obsidian-editor server ──── reads/writes ──┼── vault .md  │
│  (Express + ws, REST API)                   │              │
└──────────│──────────────────────────────────│──────────────┘
           │ HTTP API + ws /ws/mirror         │
           ▼                                  ▼
      Even G2 glasses  ←  obsidian-editor client (Even Hub app)
```

| Component | Directory | Role |
|---|---|---|
| Client | `obsidian-editor/client/` | Even Hub web app running on the G2 (RECENT / TREE / VIEW / EDIT modes) |
| Server | `obsidian-editor/server/` | HTTP API over your vault + WebSocket mirror relay |
| Plugin | `obsidian-mirror-plugin/` | Obsidian plugin that mirrors the active editor to the G2 |

## Requirements

| Tool | Purpose |
|---|---|
| Node.js 20+ | build & run everything |
| Even Realities G2 + Even app | run the client on the glasses |
| Obsidian (desktop) | vault + mirror plugin |

## Quick start

The fastest path is the guided setup. It creates the git-ignored local config files
(`server/.env`, `client/app.json`) for your connection profile — `localhost`, `lan`,
`tailscale`, or `cloudflare-warp` (private Cloudflare WARP / Zero Trust network):

```bash
npm run setup            # interactive
```

Or hand [`SETUP.md`](SETUP.md) to an AI coding agent to configure the clone for you.
The manual steps below do the same thing by hand.

### 1. Start the vault API server

```bash
cd obsidian-editor/server
npm install
cp .env.example .env        # set OBSIDIAN_VAULT_ROOT to your vault path
npm run build && npm start
```

See [`obsidian-editor/server/README.md`](obsidian-editor/server/README.md) for the API reference and a systemd / Tailscale deployment example.

### 2. Configure and pack the G2 client

```bash
cd obsidian-editor/client
npm install
cp app.json.example app.json   # edit the network whitelist for YOUR server origin(s)
npm run pack                   # produces the Even Hub package
```

The `app.json` whitelist must contain every origin the client will talk to (vault API and, if used, the direct mirror URL). `app.json` is git-ignored so your hosts and IPs never end up in the repository.

Install the packed app through the Even Hub, open it on the G2, then set the vault API `baseUrl` (and optional Bearer token / `mirrorUrl`) in the phone-side settings form.

No glasses yet? Run the emulator on Windows:

```powershell
obsidian-editor/start-emulator.cmd            # uses http://localhost:8788
./obsidian-editor/start-emulator.ps1 -BaseUrl "http://your-server-host:8788"
```

(Optional: copy `start-emulator.local.ps1.example` to `start-emulator.local.ps1` to persist your own default `-BaseUrl`; the file is git-ignored.)

### 3. Install the Obsidian mirror plugin

```bash
cd obsidian-mirror-plugin
npm install && npm run build
cd ..
node scripts/install-plugin.mjs "<path-to-your-vault>"
```

Then in Obsidian: **Settings → Community plugins → enable "Even G2 Mirror"**, and in the plugin settings turn **Enabled** on. Two mirroring modes are available (they can run simultaneously):

- **Relay** — set `Server URL` to your obsidian-editor server, e.g. `ws://your-server-host:8788`. The plugin appends `/ws/obsidian-input` automatically.
- **Direct** — keep `Direct listen port` at `8789` and set the G2 client's `mirrorUrl` to `ws://<your-pc-ip>:8789`. Allow the port through your OS firewall.

Manual install (instead of the script): copy `obsidian-mirror-plugin/manifest.json` and `main.js` into `<vault>/.obsidian/plugins/even-g2-mirror/`.

## Configuration

All environment-specific values live in git-ignored local files — nothing personal needs to be committed:

| File (git-ignored) | Template | What goes in it |
|---|---|---|
| `obsidian-editor/server/.env` | `.env.example` | `PORT`, `OBSIDIAN_VAULT_ROOT`, optional `VAULT_API_TOKEN` |
| `obsidian-editor/client/app.json` | `app.json.example` | Even Hub manifest incl. your network whitelist |
| `obsidian-editor/start-emulator.local.ps1` | `start-emulator.local.ps1.example` | your default emulator `-BaseUrl` |
| Obsidian plugin settings | — | stored by Obsidian in the vault, never in this repo |
| G2 client settings | — | entered in the phone settings form (localStorage) |

## Using the app on the G2

Modes: **RECENT** (recently edited notes) → **TREE** (folder browser) → **VIEW** (paged Markdown viewer) → **EDIT**.

| Key | Outside EDIT | In EDIT |
|---|---|---|
| `↑` / `↓` | scroll list / page | move cursor by G2 display line |
| `Enter` | open / select | newline |
| `Esc` | back | leave EDIT (confirms if unsaved) |
| `Ctrl+S` | — | save (optimistic lock via `baseMtime`) |
| `Ctrl+N` | new `.md` note | — |
| `Ctrl+Space` | — | toggle kana IME |
| IME: `Space` / `1`–`9` / `Enter` / `F10` / `Esc` | — | convert / pick candidate / confirm / raw input / cancel |

While the mirror plugin is enabled, everything you type in Obsidian on the PC — including the IME composition text before it is committed — appears on the G2 immediately.

## Development

```bash
# client
cd obsidian-editor/client && npm install && npm test && npm run build

# server
cd obsidian-editor/server && npm install && npm test && npm run build

# plugin
cd obsidian-mirror-plugin && npm install && npm test && npm run build
```

## Files

```text
.
├── obsidian-editor/
│   ├── client/                 # Even Hub web app (G2 UI)
│   ├── server/                 # vault HTTP API + mirror relay
│   ├── start-emulator.cmd/.ps1 # Windows dev launcher (Vite + EvenHub simulator)
│   └── start-emulator.local.ps1.example
├── obsidian-mirror-plugin/     # Obsidian plugin (relay + direct hub)
├── scripts/setup.mjs           # guided config generator (npm run setup)
├── scripts/install-plugin.mjs  # copies the plugin into a vault
├── SETUP.md                    # setup procedure (agent- or human-driven)
├── LICENSE
└── README.md / README.ja.md
```

## License

MIT © hiraghi — see [LICENSE](LICENSE).
