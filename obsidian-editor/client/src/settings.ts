export interface Settings {
  baseUrl: string
  token?: string
  mirrorUrl?: string
}

interface SettingsBridge {
  setLocalStorage?: (key: string, value: string) => Promise<boolean>
  getLocalStorage?: (key: string) => Promise<string>
}

const SETTINGS_KEY = 'obsidian-editor.settings'
const DEFAULT_BASE_URL = 'http://localhost:8788'

export async function loadSettings(bridge: SettingsBridge): Promise<Settings> {
  const queryValue = parseQuerySettings(window.location.search)
  if (queryValue) return queryValue

  const bridgeValue = await tryBridgeRead(bridge)
  if (bridgeValue) return bridgeValue

  const localValue = window.localStorage.getItem(SETTINGS_KEY)
  return parseSettings(localValue) ?? { baseUrl: DEFAULT_BASE_URL }
}

export async function saveSettings(bridge: SettingsBridge, settings: Settings): Promise<void> {
  const value = JSON.stringify(settings)
  window.localStorage.setItem(SETTINGS_KEY, value)

  try {
    await bridge.setLocalStorage?.(SETTINGS_KEY, value)
  } catch {
    // Browser localStorage remains the fallback copy.
  }
}

export function mountSettingsUi(container: HTMLElement, initial: Settings | null, onSave: (settings: Settings) => void): void {
  container.innerHTML = ''
  const root = document.createElement('div')
  root.className = 'settings'

  const baseUrl = document.createElement('input')
  baseUrl.type = 'url'
  baseUrl.placeholder = DEFAULT_BASE_URL
  baseUrl.value = initial?.baseUrl ?? ''
  baseUrl.autocomplete = 'off'

  const mirrorUrl = document.createElement('input')
  mirrorUrl.type = 'url'
  mirrorUrl.placeholder = 'ws://<pc-ip>:8789 (direct mirror, optional)'
  mirrorUrl.value = initial?.mirrorUrl ?? ''
  mirrorUrl.autocomplete = 'off'

  const token = document.createElement('input')
  token.type = 'password'
  token.placeholder = 'Bearer token'
  token.value = initial?.token ?? ''
  token.autocomplete = 'off'

  const button = document.createElement('button')
  button.type = 'button'
  button.textContent = 'Save'
  button.addEventListener('click', () => {
    const next: Settings = {
      baseUrl: (baseUrl.value || DEFAULT_BASE_URL).trim(),
      mirrorUrl: mirrorUrl.value.trim() || undefined,
      token: token.value.trim() || undefined,
    }
    onSave(next)
  })

  const mirror = document.createElement('pre')
  mirror.id = 'mirror'

  root.append(baseUrl, mirrorUrl, token, button, mirror)
  container.append(root)
}

async function tryBridgeRead(bridge: SettingsBridge): Promise<Settings | null> {
  try {
    return parseSettings((await bridge.getLocalStorage?.(SETTINGS_KEY)) ?? null)
  } catch {
    return null
  }
}

function parseSettings(value: string | null): Settings | null {
  if (!value) return null
  try {
    const parsed = JSON.parse(value) as Partial<Settings>
    if (typeof parsed.baseUrl !== 'string' || parsed.baseUrl.trim().length === 0) return null
    return normalizeSettings(parsed.baseUrl, parsed.token, parsed.mirrorUrl)
  } catch {
    return null
  }
}

function parseQuerySettings(search: string): Settings | null {
  const params = new URLSearchParams(search)
  const baseUrl = params.get('baseUrl')
  if (!baseUrl) return null
  return normalizeSettings(baseUrl, params.get('token') ?? undefined, params.get('mirrorUrl') ?? undefined)
}

function normalizeSettings(baseUrl: string, token: unknown, mirrorUrl: unknown): Settings {
  return {
    baseUrl: baseUrl.trim(),
    token: typeof token === 'string' && token.trim().length > 0 ? token.trim() : undefined,
    mirrorUrl: typeof mirrorUrl === 'string' && mirrorUrl.trim().length > 0 ? mirrorUrl.trim() : undefined,
  }
}
