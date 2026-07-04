# SETUP — guided environment setup

This file is written so that **an AI coding agent (or a person) can configure a fresh
clone for the current environment**, asking the user only for the few values that
cannot be detected automatically. It assumes **real Even G2 glasses** (not the
Windows emulator).

The environment-specific files (`obsidian-editor/server/.env`,
`obsidian-editor/client/app.json`) are **git-ignored** and are never committed. This
procedure creates them from their `*.example` templates. Re-running is safe
(idempotent): existing files are only overwritten with confirmation or `--yes`.

---

## What you are producing

| File (git-ignored) | From template | Holds |
|---|---|---|
| `obsidian-editor/server/.env` | `.env.example` | `PORT`, `OBSIDIAN_VAULT_ROOT`, optional `VAULT_API_TOKEN` |
| `obsidian-editor/client/app.json` | `app.json.example` | Even Hub manifest incl. the network **whitelist** |

Two more things are configured **inside the apps** (not in this repo) and must be
entered by the user by hand — the script prints the exact values to use:

- Obsidian plugin settings (Server URL / Direct listen port)
- G2 client phone settings form (baseUrl / mirrorUrl / token)

---

## Step 0 — prerequisites (detect, don't ask)

Run these and note the results:

```bash
node -v                 # must be >= 20
```

Detectable automatically by the setup script; run manually only if you configure by hand:

- **LAN IPv4** — Windows `ipconfig`, macOS/Linux `ip addr` / `ipconfig getifaddr en0`.
- **Tailscale origin** — `tailscale status --json` → `.Self.DNSName` (→ `https://<that>`).
- **cloudflared present** — `cloudflared --version`.

---

## Step 1 — choose a connection profile

Ask the user which one matches how the glasses' phone will reach the vault server.
This is the main branch point.

| Profile | Use when | Client origin | Mirror |
|---|---|---|---|
| `localhost` | quick local test on the same machine | `http://localhost:8788` | relay |
| `lan` | phone and PC on the same Wi-Fi/LAN | `http://<pc-lan-ip>:8788` | relay, **or** direct `ws://<pc-lan-ip>:8789` |
| `tailscale` | remote access over your tailnet | `http://<magicdns>` or `https://<host>.<tailnet>.ts.net` | relay |
| `cloudflare-warp` | remote access over Cloudflare WARP (private, same Zero Trust org) | `http://<server-mesh-ip>:8788` | relay, **or** direct `ws://<server-mesh-ip>:8789` |

Notes that drive later questions:

- **Direct mirror (port 8789)** works on `lan` and `cloudflare-warp` (both are
  IP-routable). Over Tailscale use **relay** mirroring (the client derives the mirror
  socket from `baseUrl`).
- **`cloudflare-warp` is private, not public.** It uses Cloudflare WARP / Zero Trust so
  that only devices enrolled in **your** organization can reach the server — the vault is
  never exposed to the internet (unlike a public Cloudflare Tunnel hostname). It is
  **IP-based, like `lan`**: the client talks to the server's **private/Mesh IP**, so the
  phone must run the WARP / Cloudflare One client enrolled in the same org.
- Two ways to build that private network: **WARP-to-Tunnel** (run `cloudflared` on the
  server, then `cloudflared tunnel route ip add <cidr> <tunnel>`), or **Cloudflare Mesh**
  (install the Cloudflare One client on server and phone; each node gets a Mesh IP).
- The server needs no special config: CORS is `*` and it just binds `localhost:8788`.

---

## Step 2 — gather the values to ask the user

Only ask for what the chosen profile needs (everything else is detected/defaulted):

| Value | Needed for | Default / detection |
|---|---|---|
| Vault root (`OBSIDIAN_VAULT_ROOT`) | all | ask (confirm a `.obsidian`-containing folder) |
| Port | all | `8788` |
| Bearer token | all (optional) | empty = no auth |
| PC LAN IPv4 | `lan` | auto-detect, confirm |
| Direct mirror? | `lan` | ask (default no) |
| Tailscale origin | `tailscale` | auto-detect from `tailscale status`, confirm |
| Server private/Mesh IP | `cloudflare-warp` | auto-detect LAN IP as a hint; use the Mesh IP if using Cloudflare Mesh |

---

## Step 3 — generate the files

Preferred: run the setup script. It writes `.env` and `app.json`, builds the whitelist
for the profile, and prints the manual follow-up values.

Interactive:

```bash
npm run setup
```

Non-interactive (agent fills the flags from Step 2 — quote paths with spaces):

```bash
# LAN, with direct mirror
node scripts/setup.mjs --profile=lan --lan-ip=192.168.1.50 --direct \
  --vault="/path/to/vault" --yes

# Tailscale
node scripts/setup.mjs --profile=tailscale --host=http://your-magicdns \
  --vault="/path/to/vault" --yes

# Cloudflare WARP (private; IP-based, like LAN but over the WARP mesh)
node scripts/setup.mjs --profile=cloudflare-warp --host=100.96.0.5 \
  --vault="/path/to/vault" --direct --yes
```

All flags: `--profile --vault --host --lan-ip --port --token --direct --yes/--force
--non-interactive`.

If you configure by hand instead: `cp .env.example .env` and
`cp app.json.example app.json`, then edit `OBSIDIAN_VAULT_ROOT` and the
`permissions[].whitelist` array. The whitelist must list the client's HTTP(S) origin
**and** its WebSocket counterpart (`http`→`ws`, `https`→`wss`), plus `ws://<ip>:8789`
if you use the LAN direct mirror.

---

## Step 4 — build, expose, install

```bash
# server
cd obsidian-editor/server && npm install && npm run build && npm start

# client (Even Hub package)
cd obsidian-editor/client && npm install && npm run pack

# plugin
cd obsidian-mirror-plugin && npm install && npm run build
cd .. && node scripts/install-plugin.mjs "<path-to-your-vault>"
```

Connect the server for remote profiles:

```bash
# tailscale
tailscale serve --bg --http 80 localhost:8788

# cloudflare-warp (private) — option a: WARP-to-Tunnel, route this machine's subnet
cloudflared tunnel route ip add <your-subnet-cidr> <tunnel-name>

# cloudflare-warp (private) — option b: Cloudflare Mesh
# install the Cloudflare One client on the server and phone; each gets a Mesh IP
```

For `cloudflare-warp`, also enroll the **phone** in the same Zero Trust org via the WARP /
Cloudflare One app, so the Even app's WebView can reach the server's private/Mesh IP.

---

## Step 5 — enter the in-app settings (the script prints these)

- **G2 client** (phone settings form): `baseUrl` = the client origin, optional
  `mirrorUrl` (LAN direct only), optional `token`.
- **Obsidian plugin** (Settings → Community plugins → Even G2 Mirror → settings):
  - `Server URL` = the WebSocket origin printed by setup (relay). Append
    `?token=<token>` if auth is enabled.
  - `Direct listen port` = `8789` for LAN direct mirror, otherwise `0`.

---

## Step 6 — verify

```bash
# server responds and points at the right vault
curl http://localhost:8788/api/health

# tests still pass
cd obsidian-editor/client && npm test
cd ../server && npm test
cd ../../obsidian-mirror-plugin && npm test
```

For remote profiles, also confirm the origin answers from a device on that network:
`curl http://<tailscale-or-mesh-host>:8788/api/health` (`cloudflare-warp` uses the
private/Mesh IP, reachable only with WARP connected; Tailscale uses its served origin).
Then open the app on the G2 and type in Obsidian to confirm the mirror updates.
