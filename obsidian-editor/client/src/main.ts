import { OsEventTypeList, waitForEvenAppBridge, type EvenAppBridge, type EvenHubEvent } from '@evenrealities/even_hub_sdk'
import { VaultApi, VaultApiError } from './api'
import {
  clearStoredDraft,
  mountEditor,
  offsetToCursor,
  readStoredDraft,
  type EditorHandle,
  type StoredDraft,
} from './editor'
import { initGlasses, formatScreen, type GlassesRenderer } from './glasses'
import { createInitialState, reduce, type AppEvent, type AppState, type Effect } from './state'
import { loadSettings, mountSettingsUi, saveSettings, type Settings } from './settings'

const INPUT_LOCK_MS = 500
const FOREGROUND_ENTER_EVENT = 4
const DEFAULT_NEW_NOTE_DIR = 'research/Draft'
const MIRROR_RECONNECT_MS = 5000
const IME_LOOKUP_DEBOUNCE_MS = 250

interface MirrorPayload {
  type: 'mirror'
  path: string
  text: string
  cursorOffset: number
  composing: string | null
  ts: number
}

const app = document.querySelector<HTMLDivElement>('#app')
if (!app) throw new Error('#app not found')
const appRoot: HTMLDivElement = app

let settings: Settings | null = null
let api: VaultApi | null = null
let renderer: GlassesRenderer | null = null
let state: AppState = createInitialState()
let inputLockUntil = 0
let cleanedUp = false
let unsubscribe: (() => void) | null = null
let editor: EditorHandle | null = null
let editorPath: string | null = null
let mirrorSocket: WebSocket | null = null
let mirrorReconnectTimer: number | null = null
let mirrorConnectionId = 0
let latestMirrorPayload: MirrorPayload | null = null
let imeLookupTimer: number | null = null
let pendingImeLookupText: string | null = null

const bridge = await waitForEvenAppBridge()
settings = await loadSettings(bridge)
mountShell()

renderer = await initGlasses(bridge)
inputLockUntil = Date.now() + INPUT_LOCK_MS
if (!settings) {
  await renderText('Configure server on phone')
} else {
  await startApp(bridge, settings)
}

unsubscribe = bridge.onEvenHubEvent(event => {
  if (isExitEvent(event)) {
    cleanup()
    return
  }

  if (isForegroundEnterEvent(event)) {
    void handleForegroundEnter()
    return
  }

  const appEvent = toAppEvent(event)
  if (appEvent) void dispatch(appEvent)
})

window.addEventListener('keydown', event => {
  if (event.isComposing || event.keyCode === 229) return
  const textTarget = event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement
  if (!textTarget && state.current.mode !== 'edit' && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
    event.preventDefault()
    void dispatch({ type: event.key === 'ArrowUp' ? 'scrollUp' : 'scrollDown' })
    return
  }

  if (!textTarget && event.key === 'Enter' && state.current.mode !== 'edit') {
    event.preventDefault()
    void dispatch({ type: 'click' })
    return
  }

  // Escape leaves EDIT mode even when the textarea does not have focus, and
  // backs out of LIST/MIRROR like the glasses double-click gesture.
  if (!textTarget && event.key === 'Escape') {
    event.preventDefault()
    void dispatch({ type: state.current.mode === 'edit' ? 'discardEdit' : 'doubleClick' })
    return
  }

  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'n') {
    if (state.current.mode === 'list') {
      event.preventDefault()
      focusNewFileInput()
    }
  }
})
window.addEventListener('beforeunload', cleanup)

async function handleSettingsSave(bridgeInstance: EvenAppBridge, next: Settings): Promise<void> {
  settings = next
  await saveSettings(bridgeInstance, next)
  mountShell()
  await startApp(bridgeInstance, next)
}

async function startApp(bridgeInstance: EvenAppBridge, currentSettings: Settings): Promise<void> {
  api = new VaultApi(() => currentSettings)
  startMirrorConnection(currentSettings)
  await renderText('Loading...')
  try {
    const entries = await api.recent(10)
    await applyLoaded({ type: 'loadedRecent', entries })
    showDraftRecovery(readStoredDraft())
  } catch (error) {
    await renderText(`!err: ${messageFromUnknown(error)}`)
  }

  void bridgeInstance
}

async function dispatch(ev: AppEvent): Promise<void> {
  if (Date.now() < inputLockUntil) return
  await dispatchImmediate(ev)
}

async function dispatchImmediate(ev: AppEvent): Promise<void> {
  const next = reduce(state, ev)
  state = next.state
  syncCompanionUi()
  await renderState()
  await handleEffect(next.effect)
}

async function applyLoaded(ev: Extract<AppEvent, { type: 'loadedRecent' | 'loadedTree' | 'loadedFile' }>): Promise<void> {
  const next = reduce(state, ev)
  state = next.state
  syncCompanionUi()
  await renderState()
}

async function handleEffect(effect: Effect): Promise<void> {
  if (effect.kind === 'none') return
  if (effect.kind === 'exit') {
    await bridge.shutDownPageContainer(1)
    return
  }

  if (effect.kind === 'openMirror') {
    await dispatchImmediate({ type: 'openMirror' })
    if (latestMirrorPayload) {
      await dispatchImmediate({
        type: 'mirrorUpdate',
        path: latestMirrorPayload.path,
        text: latestMirrorPayload.text,
        cursorOffset: latestMirrorPayload.cursorOffset,
        composing: latestMirrorPayload.composing,
      })
    }
    return
  }

  if (!api) {
    await renderText('!err: server is not configured')
    return
  }

  if (effect.kind === 'saveFile' || effect.kind === 'createFile') {
    try {
      const result =
        effect.kind === 'saveFile'
          ? await api.saveFile(effect.path, effect.content, effect.baseMtime)
          : await api.createFile(effect.path, effect.content)
      clearStoredDraft()
      await dispatchImmediate({ type: 'saveDone', mtime: result.mtime })
    } catch (error) {
      const conflict = error instanceof VaultApiError && error.status === 409
      await dispatchImmediate({
        type: 'saveFailed',
        status: conflict ? 'conflict' : 'error',
        message: conflict ? 'Server copy changed. Reload before retry.' : messageFromUnknown(error),
      })
    }
    return
  }

  if (effect.kind === 'imeLookup') {
    scheduleImeLookup(effect.text)
    return
  }

  await renderText('Loading...')
  try {
    if (effect.kind === 'openRecent') {
      const entries = await api.recent(10)
      await applyLoaded({ type: 'loadedRecent', entries })
      return
    }

    if (effect.kind === 'openTree') {
      const tree = await api.tree(effect.path)
      await applyLoaded({ type: 'loadedTree', path: tree.path, entries: tree.entries })
      return
    }

    const file = await api.file(effect.path)
    await applyLoaded({ type: 'loadedFile', path: file.path, rawContent: file.content, mtime: file.mtime })
  } catch (error) {
    await renderText(`!err: ${messageFromUnknown(error)}`)
  }
}

async function renderState(): Promise<void> {
  const text = formatScreen(state)
  const mirror = document.querySelector<HTMLPreElement>('#mirror')
  if (mirror) mirror.textContent = text
  await renderer?.render({ kind: 'text', text })
  if (state.current.mode === 'edit') editor?.focus()
}

async function renderText(text: string): Promise<void> {
  const mirror = document.querySelector<HTMLPreElement>('#mirror')
  if (mirror) mirror.textContent = text
  await renderer?.render({ kind: 'text', text })
  if (state.current.mode === 'edit') editor?.focus()
}

function syncCompanionUi(): void {
  const current = state.current
  if (current.mode === 'edit') {
    if (editor && editorPath === current.path) {
      editor.setStatus(editorStatusText(current.status, current.message, current.ime.lookupFailed))
      editor.setBaseMtime(current.baseMtime)
      editor.setImeMode(current.ime.mode)
      editor.setImeComposingActive(current.ime.reading !== '' || current.ime.pending !== '' || current.ime.candidates !== null)
      editor.setImeCandidatesVisible(current.ime.candidates !== null)
      editor.setContent(current.draft, current.cursor.offset)
      return
    }

    editor?.unmount()
    editorPath = current.path
    editor = mountEditor(
      appRoot,
      {
        path: current.path,
        baseMtime: current.baseMtime,
        content: current.draft,
        cursorOffset: current.cursor.offset,
        status: editorStatusText(current.status, current.message, current.ime.lookupFailed),
      },
      {
        onInput: input => {
          void dispatchImmediate({ type: 'editInput', ...input })
        },
        onSave: () => {
          void dispatchImmediate({ type: 'requestSave' })
        },
        onDiscard: () => {
          void dispatchImmediate({ type: 'discardEdit' })
        },
        onImeToggle: () => {
          void dispatchImmediate({ type: 'imeToggle' })
        },
        onImeSetMode: mode => {
          void dispatchImmediate({ type: 'imeSetMode', mode })
        },
        onImeKey: key => {
          void dispatchImmediate({ type: 'imeKey', key })
        },
        onOsImeComposition: () => {
          void dispatchImmediate({ type: 'osImeDetected' })
        },
      },
    )
    editor.setImeMode(current.ime.mode)
    editor.setImeComposingActive(current.ime.reading !== '' || current.ime.pending !== '' || current.ime.candidates !== null)
    editor.setImeCandidatesVisible(current.ime.candidates !== null)
    return
  }

  if (editor) {
    editor.unmount()
    editor = null
    editorPath = null
    clearStoredDraft()
    mountShell()
  }
}

function mountShell(): void {
  mountSettingsUi(appRoot, settings, next => {
    void handleSettingsSave(bridge, next)
  })
  mountNewFileUi()
  showDraftRecovery(readStoredDraft())
}

function mountNewFileUi(): void {
  const mirror = document.querySelector<HTMLPreElement>('#mirror')
  if (!mirror || document.querySelector('#new-file-form')) return

  const form = document.createElement('form')
  form.id = 'new-file-form'

  const input = document.createElement('input')
  input.id = 'new-file-name'
  input.type = 'text'
  input.placeholder = 'new note.md'
  input.autocomplete = 'off'

  const button = document.createElement('button')
  button.type = 'submit'
  button.textContent = 'New file'

  form.append(input, button)
  form.addEventListener('submit', event => {
    event.preventDefault()
    const path = buildNewFilePath(input.value)
    if (!path) return
    input.value = ''
    void dispatchImmediate({ type: 'startNewFile', path })
  })

  mirror.before(form)
}

function showDraftRecovery(draft: StoredDraft | null): void {
  document.querySelector('#draft-recovery')?.remove()
  if (!draft || editor) return

  const mirror = document.querySelector<HTMLPreElement>('#mirror')
  if (!mirror) return

  const row = document.createElement('div')
  row.id = 'draft-recovery'

  const label = document.createElement('span')
  label.textContent = `Unsaved draft: ${draft.path}`

  const restore = document.createElement('button')
  restore.type = 'button'
  restore.textContent = 'Restore'
  restore.addEventListener('click', () => {
    row.remove()
    void dispatchImmediate({
      type: 'restoreDraft',
      path: draft.path,
      baseMtime: draft.baseMtime,
      draft: draft.draft,
      cursor: offsetToCursor(draft.draft, draft.cursorOffset),
      isNew: draft.baseMtime === 0,
    })
  })

  const discard = document.createElement('button')
  discard.type = 'button'
  discard.textContent = 'Discard'
  discard.addEventListener('click', () => {
    clearStoredDraft()
    row.remove()
  })

  row.append(label, restore, discard)
  mirror.before(row)
}

function focusNewFileInput(): void {
  const input = document.querySelector<HTMLInputElement>('#new-file-name')
  input?.focus()
}

function buildNewFilePath(rawName: string): string | null {
  const name = rawName.trim().replaceAll('\\', '/').replace(/^\/+/, '')
  if (!name) return null
  const mdName = name.toLowerCase().endsWith('.md') ? name : `${name}.md`
  const basePath = state.current.mode === 'list' && state.current.kind === 'tree' ? state.current.path : DEFAULT_NEW_NOTE_DIR
  return [basePath, mdName]
    .filter(Boolean)
    .join('/')
    .replace(/\/+/g, '/')
}

async function handleForegroundEnter(): Promise<void> {
  if (state.current.mode === 'edit') {
    editor?.focus()
    return
  }

  const draft = readStoredDraft()
  if (!draft) return

  await dispatchImmediate({
    type: 'restoreDraft',
    path: draft.path,
    baseMtime: draft.baseMtime,
    draft: draft.draft,
    cursor: offsetToCursor(draft.draft, draft.cursorOffset),
    isNew: draft.baseMtime === 0,
  })
  editor?.focus()
}

function toAppEvent(event: EvenHubEvent): AppEvent | null {
  const listType = event.listEvent ? event.listEvent.eventType ?? 0 : null
  const listIndex = event.listEvent?.currentSelectItemIndex
  if (listType === OsEventTypeList.CLICK_EVENT) return { type: 'click', index: listIndex }
  if (listType === OsEventTypeList.DOUBLE_CLICK_EVENT) return { type: 'doubleClick' }
  if (typeof listIndex === 'number') return { type: 'listSelect', index: listIndex }

  const sysType = event.sysEvent ? event.sysEvent.eventType ?? 0 : null
  const textType = event.textEvent ? event.textEvent.eventType ?? 0 : null

  if (sysType === OsEventTypeList.DOUBLE_CLICK_EVENT || textType === OsEventTypeList.DOUBLE_CLICK_EVENT) return { type: 'doubleClick' }
  if (sysType === OsEventTypeList.SCROLL_TOP_EVENT || textType === OsEventTypeList.SCROLL_TOP_EVENT) return { type: 'scrollUp' }
  if (sysType === OsEventTypeList.SCROLL_BOTTOM_EVENT || textType === OsEventTypeList.SCROLL_BOTTOM_EVENT) return { type: 'scrollDown' }
  if (sysType === OsEventTypeList.CLICK_EVENT || textType === OsEventTypeList.CLICK_EVENT) return { type: 'click' }

  return null
}

function isExitEvent(event: EvenHubEvent): boolean {
  const sysType = event.sysEvent?.eventType ?? null
  const listType = event.listEvent?.eventType ?? null
  return (
    sysType === OsEventTypeList.SYSTEM_EXIT_EVENT ||
    sysType === OsEventTypeList.ABNORMAL_EXIT_EVENT ||
    listType === OsEventTypeList.SYSTEM_EXIT_EVENT ||
    listType === OsEventTypeList.ABNORMAL_EXIT_EVENT
  )
}

function isForegroundEnterEvent(event: EvenHubEvent): boolean {
  const listType = event.listEvent?.eventType ?? null
  const sysType = event.sysEvent?.eventType ?? null
  const textType = event.textEvent?.eventType ?? null
  return listType === FOREGROUND_ENTER_EVENT || sysType === FOREGROUND_ENTER_EVENT || textType === FOREGROUND_ENTER_EVENT
}

function cleanup(): void {
  if (cleanedUp) return
  cleanedUp = true
  unsubscribe?.()
  editor?.unmount()
  if (imeLookupTimer !== null) {
    window.clearTimeout(imeLookupTimer)
    imeLookupTimer = null
  }
  stopMirrorConnection()
}

function scheduleImeLookup(text: string): void {
  pendingImeLookupText = text
  if (imeLookupTimer !== null) window.clearTimeout(imeLookupTimer)
  imeLookupTimer = window.setTimeout(() => {
    imeLookupTimer = null
    const lookupText = pendingImeLookupText
    pendingImeLookupText = null
    if (lookupText) void runImeLookup(lookupText)
  }, IME_LOOKUP_DEBOUNCE_MS)
}

async function runImeLookup(text: string): Promise<void> {
  if (!api) return
  try {
    const candidates = await api.imeCandidates(text)
    await dispatchImmediate({ type: 'imeCandidates', text, candidates })
  } catch {
    await dispatchImmediate({ type: 'imeCandidates', text, candidates: [], error: true })
  }
}

function editorStatusText(status: string, message: string | undefined, imeLookupFailed: boolean): string {
  if (status === 'saving') return 'Saving...'
  if (status === 'conflict') return message ?? 'Server copy changed. Reload before retry.'
  if (status === 'error') return message ?? 'Save failed'
  if (status === 'confirm-discard') return message ?? 'Press discard again to confirm'
  if (imeLookupFailed) return 'IME candidates unavailable (server?)'
  return message ?? 'Editing'
}

function messageFromUnknown(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function startMirrorConnection(currentSettings: Settings): void {
  stopMirrorConnection()
  const connectionId = ++mirrorConnectionId
  const url = safeMirrorEndpoint(currentSettings)
  if (!url) return

  const connect = () => {
    if (cleanedUp || connectionId !== mirrorConnectionId) return
    let socket: WebSocket
    try {
      socket = new WebSocket(url)
    } catch {
      scheduleMirrorReconnect(connectionId, connect)
      return
    }

    mirrorSocket = socket
    socket.addEventListener('message', event => {
      const payload = parseMirrorPayload(event.data)
      if (!payload) return
      latestMirrorPayload = payload
      void dispatchImmediate({
        type: 'mirrorUpdate',
        path: payload.path,
        text: payload.text,
        cursorOffset: payload.cursorOffset,
        composing: payload.composing,
      })
    })
    socket.addEventListener('close', () => {
      if (mirrorSocket === socket) mirrorSocket = null
      scheduleMirrorReconnect(connectionId, connect)
    })
    socket.addEventListener('error', () => {
      socket.close()
    })
  }

  connect()
}

function stopMirrorConnection(): void {
  mirrorConnectionId += 1
  if (mirrorReconnectTimer !== null) {
    window.clearTimeout(mirrorReconnectTimer)
    mirrorReconnectTimer = null
  }
  if (mirrorSocket) {
    const socket = mirrorSocket
    mirrorSocket = null
    socket.close()
  }
}

function scheduleMirrorReconnect(connectionId: number, connect: () => void): void {
  if (cleanedUp || connectionId !== mirrorConnectionId || mirrorReconnectTimer !== null) return
  mirrorReconnectTimer = window.setTimeout(() => {
    mirrorReconnectTimer = null
    connect()
  }, MIRROR_RECONNECT_MS)
}

export function mirrorEndpoint(currentSettings: Settings): string {
  const source = currentSettings.mirrorUrl?.trim() || currentSettings.baseUrl
  const base = wsUrl(source)
  const token = currentSettings.token ? `?token=${encodeURIComponent(currentSettings.token)}` : ''
  return `${base}/ws/mirror${token}`
}

function safeMirrorEndpoint(currentSettings: Settings): string | null {
  try {
    return mirrorEndpoint(currentSettings)
  } catch {
    return null
  }
}

function wsUrl(baseUrl: string): string {
  const parsed = new URL(baseUrl)
  if (parsed.protocol === 'https:') parsed.protocol = 'wss:'
  else parsed.protocol = 'ws:'
  return parsed.toString().replace(/\/$/, '')
}

function parseMirrorPayload(data: unknown): MirrorPayload | null {
  if (typeof data !== 'string') return null
  try {
    const parsed: unknown = JSON.parse(data)
    if (!isRecord(parsed) || parsed.type !== 'mirror') return null
    if (typeof parsed.path !== 'string') return null
    if (typeof parsed.text !== 'string') return null
    if (typeof parsed.cursorOffset !== 'number' || !Number.isFinite(parsed.cursorOffset)) return null
    if (parsed.composing !== null && typeof parsed.composing !== 'string') return null
    if (typeof parsed.ts !== 'number' || !Number.isFinite(parsed.ts)) return null
    return {
      type: 'mirror',
      path: parsed.path,
      text: parsed.text,
      cursorOffset: parsed.cursorOffset,
      composing: parsed.composing,
      ts: parsed.ts,
    }
  } catch {
    return null
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
