# Even G2 Mirror (Obsidian plugin)

Mirrors the active Obsidian desktop editor text, cursor offset, and current IME composition text to the Even G2 glasses — either through the obsidian-editor server (relay mode) or through a WebSocket server hosted by the plugin itself (direct mode).

## Build

```powershell
npm install
npm run build
```

The build bundles `src/main.ts` into `main.js` (the `ws` dependency is bundled; `obsidian` and CodeMirror packages are provided by the Obsidian runtime).

## Install in Obsidian

From the repository root you can use the install script:

```bash
node scripts/install-plugin.mjs "<path-to-your-vault>"
```

Or copy the files manually into your vault plugin folder:

```text
<vault>/.obsidian/plugins/even-g2-mirror/manifest.json
<vault>/.obsidian/plugins/even-g2-mirror/main.js
```

Then enable `Even G2 Mirror` under Settings → Community plugins (turn off Restricted mode if needed).

## Settings

- `Enabled`: master toggle for mirroring.
- `Server URL`: relay WebSocket URL of the obsidian-editor server, for example `ws://your-server-host:8788` (the plugin appends `/ws/obsidian-input` automatically). Leave this empty to disable relay forwarding.
- `Direct listen port`: WebSocket server port for direct G2 connections. The default is `8789`; set `0` to disable direct connections.

For direct G2 mirroring, set the G2 client `mirrorUrl` setting to `ws://<your-pc-ip>:8789` (the client appends `/ws/mirror` automatically). Your OS firewall must allow inbound private-network connections to Obsidian/Node on this port.

If the vault API server is configured with a token, include it on the server URL query string, for example `ws://your-server-host:8788?token=<your-token>`.
