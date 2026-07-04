#!/usr/bin/env node
// Idempotent environment setup for even-g2-obsidian.
//
// Generates the git-ignored local config files from their *.example templates,
// filled in for one of four connection profiles:
//   localhost | lan | tailscale | cloudflare-warp
//
// Usage (interactive):
//   node scripts/setup.mjs
//
// Usage (non-interactive, e.g. driven by an AI agent following SETUP.md):
//   node scripts/setup.mjs --profile=cloudflare-warp --host=100.96.0.5 \
//     --vault="/home/you/vault" --direct --yes
//   node scripts/setup.mjs --profile=lan --lan-ip=192.168.1.50 --direct \
//     --vault="C:\\Users\\you\\vault" --yes
//   node scripts/setup.mjs --profile=tailscale --host=http://your-magicdns \
//     --vault=/home/you/vault --yes
//
// Flags:
//   --profile=localhost|lan|tailscale|cloudflare-warp
//   --vault=<OBSIDIAN_VAULT_ROOT>       (required)
//   --host=<tailscale origin, or cloudflare-warp private/Mesh IP>
//   --lan-ip=<ipv4>                     (lan; auto-detected if omitted)
//   --port=<int>                        (default 8788)
//   --token=<bearer>                    (optional; empty = no auth)
//   --direct                            (lan: also expose direct mirror :8789)
//   --yes / --force                     (overwrite existing files without asking)
//   --non-interactive                   (never prompt; fail if a value is missing)

import { readFile, writeFile, access } from 'node:fs/promises'
import { constants } from 'node:fs'
import { join, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createInterface } from 'node:readline/promises'
import { stdin, stdout } from 'node:process'
import { networkInterfaces } from 'node:os'
import { execFileSync } from 'node:child_process'

const PROFILES = ['localhost', 'lan', 'tailscale', 'cloudflare-warp']
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')

const PATHS = {
  serverEnv: join(repoRoot, 'obsidian-editor', 'server', '.env'),
  clientAppJson: join(repoRoot, 'obsidian-editor', 'client', 'app.json'),
  clientAppJsonExample: join(repoRoot, 'obsidian-editor', 'client', 'app.json.example'),
}

const args = parseArgs(process.argv.slice(2))
const interactive = stdin.isTTY && !args['non-interactive']
const overwrite = Boolean(args.yes || args.force)

async function main() {
  const rl = interactive ? createInterface({ input: stdin, output: stdout }) : null
  const ask = async (question, fallback) => {
    if (!rl) return fallback
    const answer = (await rl.question(fallback ? `${question} [${fallback}]: ` : `${question}: `)).trim()
    return answer || fallback
  }
  const confirm = async (question, def = true) => {
    if (overwrite) return true
    if (!rl) return false
    const hint = def ? 'Y/n' : 'y/N'
    const answer = (await rl.question(`${question} (${hint}): `)).trim().toLowerCase()
    if (!answer) return def
    return answer.startsWith('y')
  }

  try {
    // 1. Profile
    let profile = args.profile
    if (!profile) {
      profile = await ask(`Connection profile (${PROFILES.join(' / ')})`, 'localhost')
    }
    if (!PROFILES.includes(profile)) fail(`Unknown profile "${profile}". Choose one of: ${PROFILES.join(', ')}`)

    // 2. Vault root
    let vault = args.vault
    if (!vault) vault = await ask('Obsidian vault root (OBSIDIAN_VAULT_ROOT)', '')
    if (!vault) fail('A vault root path is required (pass --vault or answer the prompt).')

    // 3. Port + token
    const port = String(args.port ?? (await ask('Server port', '8788')))
    if (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535) fail(`Invalid port: ${port}`)
    const token = args.token !== undefined ? args.token : await ask('Bearer token (blank = no auth)', '')

    // 4. Profile-specific host / options
    const opts = { port, direct: Boolean(args.direct) }
    if (profile === 'lan') {
      opts.lanIp = args['lan-ip'] || detectLanIp() || (await ask('This PC LAN IPv4', ''))
      if (!opts.lanIp) fail('Could not determine a LAN IP. Pass --lan-ip=<ipv4>.')
      if (!args.profile && !args.direct && rl) {
        opts.direct = await confirm('Also expose the direct mirror on port 8789?', false)
      }
    } else if (profile === 'tailscale') {
      const detected = detectTailscaleOrigin()
      opts.host = args.host || (await ask('Tailscale origin (http://<magicdns> or https://<host>.<tailnet>.ts.net)', detected || ''))
      if (!opts.host) fail('A Tailscale origin is required. Pass --host=http://your-magicdns.')
    } else if (profile === 'cloudflare-warp') {
      const raw = args.host || args.ip || detectLanIp() || (await ask('Server private/Mesh IP reachable over Cloudflare WARP', ''))
      opts.ip = String(raw || '').replace(/^https?:\/\//, '').replace(/[/:].*$/, '')
      if (!opts.ip) fail('A private/Mesh IP is required. Pass --host=<mesh-or-private-ip>.')
      if (!args.profile && !args.direct && rl) {
        opts.direct = await confirm('Also expose the direct mirror on port 8789 (works over WARP too)?', false)
      }
    }

    const cfg = deriveConfig(profile, opts)

    // 5. Write files
    const envBody = `PORT=${port}\nOBSIDIAN_VAULT_ROOT=${vault}\nVAULT_API_TOKEN=${token}\n`
    await maybeWrite(PATHS.serverEnv, envBody, confirm)

    const appJson = JSON.parse(await readFile(PATHS.clientAppJsonExample, 'utf8'))
    const net = appJson.permissions?.find(p => p.name === 'network')
    if (!net) fail('app.json.example is missing a "network" permission block.')
    net.whitelist = cfg.whitelist
    await maybeWrite(PATHS.clientAppJson, JSON.stringify(appJson, null, 2) + '\n', confirm)

    // 6. Summary + manual steps
    printSummary(profile, cfg, opts, { vault, token })
  } finally {
    rl?.close()
  }
}

function deriveConfig(profile, opts) {
  const { port } = opts
  if (profile === 'localhost') {
    const http = `http://localhost:${port}`
    return { httpOrigin: http, whitelist: [http, toWs(http)], pluginServerUrl: toWs(http), clientBaseUrl: http, clientMirrorUrl: null }
  }
  if (profile === 'lan' || profile === 'cloudflare-warp') {
    const ip = profile === 'lan' ? opts.lanIp : opts.ip
    const http = `http://${ip}:${port}`
    const whitelist = [http, toWs(http)]
    let clientMirrorUrl = null
    if (opts.direct) {
      const directWs = `ws://${ip}:8789`
      whitelist.push(directWs)
      clientMirrorUrl = directWs
    }
    return { httpOrigin: http, whitelist, pluginServerUrl: toWs(http), clientBaseUrl: http, clientMirrorUrl }
  }
  // tailscale
  const http = normalizeOrigin(opts.host, 'http')
  return { httpOrigin: http, whitelist: [http, toWs(http)], pluginServerUrl: toWs(http), clientBaseUrl: http, clientMirrorUrl: null }
}

function toWs(origin) {
  const u = new URL(origin)
  u.protocol = u.protocol === 'https:' ? 'wss:' : 'ws:'
  // Strip trailing slash / path — whitelist entries are bare origins.
  return `${u.protocol}//${u.host}`
}

function normalizeOrigin(raw, defaultScheme) {
  const trimmed = String(raw).trim().replace(/\/$/, '')
  if (/^https?:\/\//.test(trimmed)) return trimmed
  const scheme = trimmed.includes('.ts.net') ? 'https' : defaultScheme
  return `${scheme}://${trimmed}`
}

async function maybeWrite(path, body, confirm) {
  const exists = await fileExists(path)
  if (exists && !overwrite) {
    const ok = await confirm(`${rel(path)} already exists. Overwrite?`, false)
    if (!ok) {
      console.log(`  skipped ${rel(path)}`)
      return
    }
  }
  await writeFile(path, body, 'utf8')
  console.log(`  ${exists ? 'updated' : 'created'} ${rel(path)}`)
}

function printSummary(profile, cfg, opts, { vault, token }) {
  console.log('\n─── Setup complete ───')
  console.log(`Profile:        ${profile}`)
  console.log(`Vault root:     ${vault}`)
  console.log(`Auth token:     ${token ? '(set)' : '(none)'}`)
  console.log(`Client baseUrl: ${cfg.clientBaseUrl}`)
  console.log(`app.json whitelist:`)
  for (const o of cfg.whitelist) console.log(`  - ${o}`)

  console.log('\nNext steps (things this script cannot set for you):')
  console.log('  1. Build & start the server:')
  console.log('       cd obsidian-editor/server && npm install && npm run build && npm start')

  if (profile === 'tailscale') {
    console.log('  2. Expose it over Tailscale (persists across reboots):')
    console.log(`       tailscale serve --bg --http 80 localhost:${opts.port}`)
  } else if (profile === 'cloudflare-warp') {
    console.log('  2. Join the server and the phone to the same Cloudflare private network')
    console.log('     (Zero Trust org — no public exposure). Either:')
    console.log('       a) WARP-to-Tunnel: run cloudflared on this machine, then route its subnet:')
    console.log('            cloudflared tunnel route ip add <your-subnet-cidr> <tunnel-name>')
    console.log('       b) Cloudflare Mesh: install the Cloudflare One client on the server and phone;')
    console.log('          each node gets a Mesh IP — use the server Mesh IP as the address above.')
    console.log('     Enroll the phone via the WARP / Cloudflare One app in the same org.')
  }

  console.log('  3. Pack & install the G2 client, then in the phone settings form set:')
  console.log(`       baseUrl  = ${cfg.clientBaseUrl}`)
  if (cfg.clientMirrorUrl) console.log(`       mirrorUrl = ${cfg.clientMirrorUrl}   (direct mirror)`)
  if (token) console.log(`       token    = (the bearer token you configured)`)

  console.log('  4. Install & enable the Obsidian plugin, then in its settings set:')
  if (opts.direct) {
    console.log(`       Server URL         = ${cfg.pluginServerUrl}   (relay)`)
    console.log('       Direct listen port = 8789   (direct mirror; open the OS firewall)')
  } else {
    console.log(`       Server URL         = ${cfg.pluginServerUrl}`)
    console.log('       Direct listen port = 0   (relay only)')
  }
  if (token) console.log(`       (append ?token=<token> to the Server URL if auth is enabled)`)
  console.log('')
}

// ── detection helpers ──────────────────────────────────────────────────────
function detectLanIp() {
  const ifaces = networkInterfaces()
  const candidates = []
  for (const list of Object.values(ifaces)) {
    for (const ni of list ?? []) {
      if (ni.family === 'IPv4' && !ni.internal) candidates.push(ni.address)
    }
  }
  // Prefer common private ranges.
  return (
    candidates.find(a => a.startsWith('192.168.')) ||
    candidates.find(a => a.startsWith('10.')) ||
    candidates.find(a => /^172\.(1[6-9]|2\d|3[01])\./.test(a)) ||
    candidates[0] ||
    null
  )
}

function detectTailscaleOrigin() {
  try {
    const out = execFileSync('tailscale', ['status', '--json'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
    const status = JSON.parse(out)
    const dns = status?.Self?.DNSName
    if (typeof dns === 'string' && dns.length > 0) return `https://${dns.replace(/\.$/, '')}`
  } catch {
    // tailscale not installed / not running — best effort only.
  }
  return null
}

// ── tiny utilities ─────────────────────────────────────────────────────────
function parseArgs(argv) {
  const out = {}
  for (const a of argv) {
    const m = /^--([^=]+)(?:=(.*))?$/.exec(a)
    if (!m) continue
    out[m[1]] = m[2] === undefined ? true : m[2]
  }
  return out
}

async function fileExists(path) {
  try {
    await access(path, constants.F_OK)
    return true
  } catch {
    return false
  }
}

function rel(path) {
  return path.slice(repoRoot.length + 1).replaceAll('\\', '/')
}

function fail(message) {
  console.error(`\nsetup: ${message}`)
  process.exit(1)
}

main().catch(err => {
  console.error(err)
  process.exit(1)
})
