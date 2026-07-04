# Obsidian Vault API

HTTP API server for browsing and editing Markdown files under an Obsidian vault root.

## Setup

```bash
npm install
cp .env.example .env
OBSIDIAN_VAULT_ROOT=/path/to/your/obsidian-vault npm run dev
```

Environment variables:

- `PORT`: HTTP bind port. Defaults to `8788`.
- `OBSIDIAN_VAULT_ROOT`: required vault root directory.
- `VAULT_API_TOKEN`: optional Bearer token. When set, every `/api/*` request must send `Authorization: Bearer <token>`.

## Commands

```bash
npm run build
npm test
npm start
```

`npm run build` compiles TypeScript into `dist/`. `npm test` runs vitest integration tests against temporary fixture vaults only.

## API

- `GET /api/health`
- `GET /api/tree?path=<dir>`
- `GET /api/recent?limit=10`
- `GET /api/file?path=<file>`
- `PUT /api/file?path=<file>` with `{ "content": "...", "baseMtime": 123 }`
- `POST /api/file?path=<file>` with `{ "content": "..." }`
- `DELETE /api/file?path=<file>`

Responses are JSON. Errors use `{ "error": "message" }`. Writes and creates are limited to `.md` files. Path resolution and realpath checks keep all access inside `OBSIDIAN_VAULT_ROOT`, including symlink targets.

## Deployment example (Linux, systemd user service)

Run the compiled server as a systemd user service on the machine that hosts your vault. Deploy the app under a directory of your choice (the example below uses `~/runtime/obsidian-vault-api`).

Unit file: `~/.config/systemd/user/obsidian-vault-api.service`

```ini
[Unit]
Description=Obsidian Vault API

[Service]
WorkingDirectory=%h/runtime/obsidian-vault-api
ExecStart=/usr/bin/node %h/runtime/obsidian-vault-api/dist/index.js
Environment=OBSIDIAN_VAULT_ROOT=/path/to/your/obsidian-vault
Environment=PORT=8788
Restart=on-failure
RestartSec=5

[Install]
WantedBy=default.target
```

Enable and start it (replace `<user>` with your Linux user name):

```bash
systemctl --user daemon-reload
systemctl --user enable --now obsidian-vault-api
loginctl enable-linger <user>
```

`loginctl enable-linger` keeps the user service running across logout/reboot (`loginctl show-user <user>` should report `Linger=yes`). Follow logs with:

```bash
journalctl --user -u obsidian-vault-api -f
```

### Exposing the server (optional, e.g. Tailscale Serve)

If the G2 phone app and the server are not on the same LAN, one easy option is [Tailscale Serve](https://tailscale.com/kb/1312/serve) with MagicDNS:

```bash
tailscale serve --bg --http 80 localhost:8788
```

Tailscale Serve persists across reboots automatically. Keep `VAULT_API_TOKEN` empty for Tailscale-only access, or set it to a private token and configure the client to send the matching Bearer header. Add the resulting origin, for example `http://<your-magicdns-name>` or `https://<host>.<tailnet>.ts.net`, to the Even Hub `app.json` network whitelist for the client app.

When replacing an older `nohup`-started instance, kill the child `node dist/index.js` process too. Leaving it alive keeps port `8788` bound and makes the systemd service crashloop with `EADDRINUSE`.
