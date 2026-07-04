import { moveOffsetByG2Line } from './glasses'
import { canStartComposition } from './romaji'

export interface CursorPosition {
  offset: number
  line: number
  col: number
}

export interface StoredDraft {
  path: string
  baseMtime: number
  draft: string
  cursorOffset: number
  ts: number
}

export interface EditorHandle {
  focus(): void
  setStatus(status: string): void
  setBaseMtime(baseMtime: number): void
  setContent(content: string, cursorOffset: number): void
  setImeMode(mode: 'direct' | 'kana'): void
  setImeComposingActive(active: boolean): void
  setImeCandidatesVisible(visible: boolean): void
  unmount(): void
}

export const DRAFT_STORAGE_KEY = 'obsidian-editor.draft'

export function mountEditor(
  container: HTMLElement,
  initial: { path: string; baseMtime: number; content: string; cursorOffset: number; status?: string },
  callbacks: {
    onInput(input: { draft: string; cursor: CursorPosition; composing?: string }): void
    onSave(): void
    onDiscard(): void
    onImeToggle?(): void
    onImeSetMode?(mode: 'direct' | 'kana'): void
    onImeKey?(key: string): void
    onOsImeComposition?(): void
  },
): EditorHandle {
  container.innerHTML = ''

  const root = document.createElement('div')
  root.className = 'editor'

  const toolbar = document.createElement('div')
  toolbar.className = 'editor-toolbar'

  const status = document.createElement('span')
  status.className = 'editor-status'
  status.textContent = initial.status ?? 'Editing'

  const imeModeIndicator = document.createElement('span')
  imeModeIndicator.className = 'editor-ime-mode'
  imeModeIndicator.textContent = 'A'

  const save = document.createElement('button')
  save.type = 'button'
  save.textContent = 'Save'
  save.addEventListener('click', callbacks.onSave)

  const discard = document.createElement('button')
  discard.type = 'button'
  discard.textContent = 'Discard'
  discard.addEventListener('click', callbacks.onDiscard)

  const textarea = document.createElement('textarea')
  textarea.value = initial.content
  textarea.spellcheck = false
  textarea.autocapitalize = 'off'
  textarea.autocomplete = 'off'
  textarea.wrap = 'soft'
  textarea.setAttribute('aria-label', `Edit ${initial.path}`)

  toolbar.append(status, imeModeIndicator, save, discard)
  root.append(toolbar, textarea)
  container.append(root)

  const initialOffset = clamp(initial.cursorOffset, 0, textarea.value.length)
  textarea.setSelectionRange(initialOffset, initialOffset)

  let composing: string | undefined
  let draftBaseMtime = initial.baseMtime
  let imeMode: 'direct' | 'kana' = 'direct'
  let imeComposingActive = false
  let lastValue = textarea.value
  let lastOffset = initialOffset
  let lastComposing: string | undefined

  const emit = (nextComposing = composing) => {
    const offset = clamp(textarea.selectionStart ?? 0, 0, textarea.value.length)
    if (textarea.value === lastValue && offset === lastOffset && nextComposing === lastComposing) return

    lastValue = textarea.value
    lastOffset = offset
    lastComposing = nextComposing
    writeStoredDraft({
      path: initial.path,
      baseMtime: draftBaseMtime,
      draft: textarea.value,
      cursorOffset: offset,
      ts: Date.now(),
    })
    callbacks.onInput({ draft: textarea.value, cursor: offsetToCursor(textarea.value, offset), composing: nextComposing })
  }

  const emitSelection = () => {
    if (composing !== undefined) return
    emit(undefined)
  }

  textarea.addEventListener('keydown', event => {
    if (event.isComposing || event.keyCode === 229) return
    if (event.key === 'Convert') {
      event.preventDefault()
      callbacks.onImeSetMode?.('kana')
      return
    }
    if (event.key === 'NonConvert') {
      event.preventDefault()
      callbacks.onImeSetMode?.('direct')
      return
    }
    if (isZenkakuHankakuKey(event.key)) {
      event.preventDefault()
      callbacks.onImeToggle?.()
      return
    }
    if (event.ctrlKey && event.key === ' ') {
      event.preventDefault()
      callbacks.onImeToggle?.()
      return
    }
    if (imeMode === 'kana') {
      const imeKey = toImeKey(event)
      if (imeKey && (imeComposingActive || canStartComposition(imeKey))) {
        event.preventDefault()
        callbacks.onImeKey?.(imeKey)
        return
      }
    }
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault()
      const offset = clamp(textarea.selectionStart ?? 0, 0, textarea.value.length)
      const nextOffset = moveOffsetByG2Line(textarea.value, offset, event.key === 'ArrowDown' ? 1 : -1)
      textarea.setSelectionRange(nextOffset, nextOffset)
      emitSelection()
      return
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
      event.preventDefault()
      callbacks.onSave()
      return
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      callbacks.onDiscard()
    }
  })

  textarea.addEventListener('compositionstart', event => {
    composing = event.data
    callbacks.onOsImeComposition?.()
    emit(composing)
  })

  textarea.addEventListener('compositionupdate', event => {
    composing = event.data
    emit(composing)
  })

  textarea.addEventListener('compositionend', () => {
    composing = undefined
    emit(undefined)
  })

  textarea.addEventListener('input', event => {
    const inputEvent = event as InputEvent
    if (inputEvent.inputType === 'insertCompositionText') return
    emit(composing)
  })

  textarea.addEventListener('keyup', emitSelection)
  textarea.addEventListener('click', emitSelection)
  document.addEventListener('selectionchange', emitSelection)

  textarea.focus()
  window.setTimeout(() => textarea.focus(), 0)

  return {
    focus() {
      textarea.focus()
    },
    setStatus(next: string) {
      status.textContent = next
      save.disabled = next === 'Saving...'
    },
    setBaseMtime(next: number) {
      draftBaseMtime = next
    },
    setContent(content: string, cursorOffset: number) {
      const offset = clamp(cursorOffset, 0, content.length)
      if (textarea.value !== content) textarea.value = content
      textarea.setSelectionRange(offset, offset)
      lastValue = textarea.value
      lastOffset = offset
    },
    setImeMode(next: 'direct' | 'kana') {
      imeMode = next
      imeModeIndicator.textContent = next === 'kana' ? 'あ' : 'A'
    },
    setImeComposingActive(next: boolean) {
      imeComposingActive = next
    },
    setImeCandidatesVisible(next: boolean) {
      void next
    },
    unmount() {
      document.removeEventListener('selectionchange', emitSelection)
      container.innerHTML = ''
    },
  }
}

function isZenkakuHankakuKey(key: string): boolean {
  return key === 'Zenkaku' || key === 'Hankaku' || key === 'ZenkakuHankaku' || key === 'KanjiMode'
}

function toImeKey(event: KeyboardEvent): string | null {
  if (event.ctrlKey || event.metaKey || event.altKey) return null
  if (event.key === 'Backspace') return 'Backspace'
  if (event.key === ' ') return 'Space'
  if (event.key === 'Enter') return 'Enter'
  if (event.key === 'Escape') return 'Escape'
  if (event.key === 'ArrowUp') return 'ArrowUp'
  if (event.key === 'ArrowDown') return 'ArrowDown'
  if (event.key === 'F10') return 'F10'
  if (/^[1-9]$/.test(event.key)) return event.key
  if (event.key.length === 1 && /^[ -~]$/.test(event.key)) return event.key
  return null
}

export function offsetToCursor(draft: string, rawOffset: number): CursorPosition {
  const offset = clamp(rawOffset, 0, draft.length)
  const before = draft.slice(0, offset)
  const lines = before.split('\n')
  return {
    offset,
    line: lines.length,
    col: (lines.at(-1) ?? '').length + 1,
  }
}

export function readStoredDraft(): StoredDraft | null {
  const raw = window.localStorage.getItem(DRAFT_STORAGE_KEY)
  if (!raw) return null

  try {
    const parsed = JSON.parse(raw) as Partial<StoredDraft>
    if (typeof parsed.path !== 'string') return null
    if (typeof parsed.baseMtime !== 'number') return null
    if (typeof parsed.draft !== 'string') return null
    if (typeof parsed.cursorOffset !== 'number') return null
    if (typeof parsed.ts !== 'number') return null
    return {
      path: parsed.path,
      baseMtime: parsed.baseMtime,
      draft: parsed.draft,
      cursorOffset: parsed.cursorOffset,
      ts: parsed.ts,
    }
  } catch {
    return null
  }
}

export function writeStoredDraft(draft: StoredDraft): void {
  window.localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(draft))
}

export function clearStoredDraft(): void {
  window.localStorage.removeItem(DRAFT_STORAGE_KEY)
}

function clamp(value: number, min: number, max: number): number {
  if (max < min) return min
  return Math.min(max, Math.max(min, value))
}
