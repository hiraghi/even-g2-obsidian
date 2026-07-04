#!/usr/bin/env node
// Installs the Even G2 Mirror plugin into an Obsidian vault.
// Usage: node scripts/install-plugin.mjs <path-to-vault>

import { cp, mkdir, stat } from 'node:fs/promises'
import { join, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const PLUGIN_ID = 'even-g2-mirror'
const FILES = ['manifest.json', 'main.js']

const vaultArg = process.argv[2]
if (!vaultArg) {
  console.error('Usage: node scripts/install-plugin.mjs <path-to-vault>')
  process.exit(1)
}

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const pluginDir = join(repoRoot, 'obsidian-mirror-plugin')
const vaultRoot = resolve(vaultArg)

try {
  const s = await stat(join(vaultRoot, '.obsidian'))
  if (!s.isDirectory()) throw new Error('not a directory')
} catch {
  console.error(`No .obsidian directory found under: ${vaultRoot}`)
  console.error('Pass the root folder of an Obsidian vault (open it in Obsidian at least once).')
  process.exit(1)
}

try {
  await stat(join(pluginDir, 'main.js'))
} catch {
  console.error('obsidian-mirror-plugin/main.js not found. Run "npm run build" in obsidian-mirror-plugin/ first.')
  process.exit(1)
}

const target = join(vaultRoot, '.obsidian', 'plugins', PLUGIN_ID)
await mkdir(target, { recursive: true })
for (const file of FILES) {
  await cp(join(pluginDir, file), join(target, file))
  console.log(`copied ${file} -> ${join(target, file)}`)
}

console.log(`\nInstalled. In Obsidian, enable "Even G2 Mirror" under Settings -> Community plugins.`)
