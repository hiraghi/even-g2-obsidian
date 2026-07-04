import type { VaultEntry } from './api'
import { mirrorInfo } from './glasses'
import { appendRomaji, type RomajiState } from './romaji'

export type ListKind = 'recent' | 'tree'

export interface ListItem {
  label: string
  kind: 'browse-root' | 'mirror' | 'dir' | 'file'
  path: string
}

export interface ListState {
  mode: 'list'
  kind: ListKind
  title: string
  path: string
  items: ListItem[]
  selectedIndex: number
  exitRequested?: false
}

export interface EditState {
  mode: 'edit'
  title: string
  path: string
  baseMtime: number
  draft: string
  dirty: boolean
  cursor: { offset: number; line: number; col: number }
  composing?: string
  status: 'editing' | 'saving' | 'conflict' | 'error' | 'confirm-discard'
  message?: string
  scrollLine: number | null
  isNew?: boolean
  ime: ImeState
}

export interface ImeState extends RomajiState {
  mode: 'direct' | 'kana'
  raw: string
  candidates: string[] | null
  selected: number
  lookupFailed: boolean
}

export interface MirrorState {
  mode: 'mirror'
  title: 'MIRROR'
  path: string
  text: string
  cursorOffset: number
  composing?: string
  scrollLine: number | null
}

export type ScreenState = ListState | EditState | MirrorState

export interface AppState {
  current: ScreenState
  stack: ScreenState[]
  exitRequested: boolean
}

export type AppEvent =
  | { type: 'scrollUp' | 'scrollDown' | 'doubleClick' }
  | { type: 'click'; index?: number }
  | { type: 'listSelect'; index: number }
  | { type: 'loadedRecent'; entries: VaultEntry[] }
  | { type: 'loadedTree'; path: string; entries: VaultEntry[] }
  | { type: 'loadedFile'; path: string; rawContent: string; mtime: number }
  | { type: 'startNewFile'; path: string }
  | { type: 'restoreDraft'; path: string; baseMtime: number; draft: string; cursor: EditState['cursor']; isNew?: boolean }
  | { type: 'editInput'; draft: string; cursor: EditState['cursor']; composing?: string }
  | { type: 'imeToggle' }
  | { type: 'imeSetMode'; mode: 'direct' | 'kana' }
  | { type: 'imeKey'; key: string }
  | { type: 'imeCandidates'; text: string; candidates: string[]; error?: boolean }
  | { type: 'osImeDetected' }
  | { type: 'openMirror' }
  | { type: 'mirrorUpdate'; path: string; text: string; cursorOffset: number; composing?: string | null }
  | { type: 'requestSave' }
  | { type: 'saveDone'; mtime: number }
  | { type: 'saveFailed'; status: 'conflict' | 'error'; message: string }
  | { type: 'discardEdit' }

export type Effect =
  | { kind: 'openTree'; path: string }
  | { kind: 'openFile'; path: string }
  | { kind: 'openRecent' }
  | { kind: 'openMirror' }
  | { kind: 'saveFile'; path: string; content: string; baseMtime: number }
  | { kind: 'createFile'; path: string; content: string }
  | { kind: 'imeLookup'; text: string }
  | { kind: 'none' }
  | { kind: 'exit' }

export function createInitialState(): AppState {
  return {
    current: createRecentList([]),
    stack: [],
    exitRequested: false,
  }
}

export function createRecentList(entries: VaultEntry[]): ListState {
  return {
    mode: 'list',
    kind: 'recent',
    title: 'RECENT',
    path: '',
    items: [
      { label: '[Browse vault...]', kind: 'browse-root', path: '' },
      { label: '[Obsidian mirror]', kind: 'mirror', path: '' },
      ...entries.map(entryToListItem).filter(item => item.kind === 'file' && isMarkdownPath(item.path)),
    ],
    selectedIndex: 0,
  }
}

export function createTreeList(path: string, entries: VaultEntry[]): ListState {
  return {
    mode: 'list',
    kind: 'tree',
    title: 'TREE',
    path,
    items: entries.map(entryToListItem).filter(item => item.kind !== 'file' || isMarkdownPath(item.path)),
    selectedIndex: 0,
  }
}

export function reduce(state: AppState, ev: AppEvent): { state: AppState; effect: Effect } {
  if (ev.type === 'loadedRecent') {
    return { state: { current: createRecentList(ev.entries), stack: [], exitRequested: false }, effect: { kind: 'none' } }
  }

  if (ev.type === 'loadedTree') {
    const next = createTreeList(ev.path, ev.entries)
    return { state: { ...state, current: next, exitRequested: false }, effect: { kind: 'none' } }
  }

  if (ev.type === 'loadedFile') {
    const next = createEdit(ev.path, ev.mtime, ev.rawContent, { offset: 0, line: 1, col: 1 }, false)
    return { state: { ...state, current: next, exitRequested: false }, effect: { kind: 'none' } }
  }

  if (ev.type === 'startNewFile') {
    return {
      state: {
        ...pushCurrent(state),
        current: createEdit(ev.path, 0, '', { offset: 0, line: 1, col: 1 }, true),
      },
      effect: { kind: 'none' },
    }
  }

  if (ev.type === 'restoreDraft') {
    return {
      state: {
        ...pushCurrent(state),
        current: {
          ...createEdit(ev.path, ev.baseMtime, ev.draft, ev.cursor, ev.isNew ?? ev.baseMtime === 0),
          dirty: true,
          message: 'Restored draft',
        },
      },
      effect: { kind: 'none' },
    }
  }

  if (ev.type === 'editInput') return editInput(state, ev)

  if (ev.type === 'imeToggle') return imeToggle(state)

  if (ev.type === 'imeSetMode') return imeSetMode(state, ev.mode)

  if (ev.type === 'imeKey') return imeKey(state, ev.key)

  if (ev.type === 'imeCandidates') return imeCandidates(state, ev)

  if (ev.type === 'osImeDetected') return osImeDetected(state)

  if (ev.type === 'openMirror') return openMirror(state)

  if (ev.type === 'mirrorUpdate') return mirrorUpdate(state, ev)

  if (ev.type === 'requestSave') return requestSave(state)

  if (ev.type === 'saveDone') return saveDone(state, ev.mtime)

  if (ev.type === 'saveFailed') return saveFailed(state, ev.status, ev.message)

  if (ev.type === 'discardEdit') return discardEdit(state)

  if (state.current.mode === 'edit' && state.current.ime.candidates !== null) {
    if (ev.type === 'scrollUp' || ev.type === 'scrollDown') {
      return { state: moveImeSelection(state, ev.type === 'scrollDown' ? 1 : -1), effect: { kind: 'none' } }
    }
    if (ev.type === 'click') return confirmImeCandidate(state)
    if (ev.type === 'doubleClick') return cancelIme(state)
  }

  if (ev.type === 'scrollUp' || ev.type === 'scrollDown') {
    return { state: scroll(state, ev.type === 'scrollDown' ? 1 : -1), effect: { kind: 'none' } }
  }

  if (ev.type === 'listSelect') {
    return { state: listSelect(state, ev.index), effect: { kind: 'none' } }
  }

  if (ev.type === 'doubleClick') {
    return doubleClick(state)
  }

  if (ev.type === 'click') {
    return click(state, ev.index)
  }

  return { state, effect: { kind: 'none' } }
}

function scroll(state: AppState, delta: number): AppState {
  const current = state.current
  if (current.mode === 'edit') {
    const cursor = moveCursorByLogicalLine(current.draft, current.cursor, delta)
    if (cursor.offset === current.cursor.offset && cursor.line === current.cursor.line && cursor.col === current.cursor.col) return state
    return { ...state, current: { ...current, cursor, scrollLine: null } }
  }

  if (current.mode === 'mirror') {
    const { cursorLine, totalLines } = mirrorInfo(current)
    const maxTop = Math.max(0, totalLines - 7)
    const base = current.scrollLine ?? clamp(cursorLine - 6, 0, maxTop)
    return { ...state, current: { ...current, scrollLine: clamp(base + delta, 0, maxTop) } }
  }

  return {
    ...state,
    current: {
      ...current,
      selectedIndex: clamp(current.selectedIndex + delta, 0, Math.max(0, current.items.length - 1)),
    },
  }
}

function listSelect(state: AppState, index: number): AppState {
  const current = state.current
  if (current.mode !== 'list') return state

  return {
    ...state,
    current: {
      ...current,
      selectedIndex: clamp(index, 0, Math.max(0, current.items.length - 1)),
    },
  }
}

function click(state: AppState, index?: number): { state: AppState; effect: Effect } {
  const current = state.current
  if (current.mode === 'edit') return discardEdit(state)
  if (current.mode === 'mirror') return { state, effect: { kind: 'none' } }

  void index
  const selectedIndex = current.selectedIndex
  const selectedState = selectedIndex === current.selectedIndex ? state : { ...state, current: { ...current, selectedIndex } }
  const selected = current.items[selectedIndex]
  if (!selected) return { state, effect: { kind: 'none' } }

  if (selected.kind === 'browse-root' || selected.kind === 'dir') {
    return { state: pushCurrent(selectedState), effect: { kind: 'openTree', path: selected.path } }
  }

  if (selected.kind === 'mirror') {
    return { state: selectedState, effect: { kind: 'openMirror' } }
  }

  if (!isMarkdownPath(selected.path)) return { state: selectedState, effect: { kind: 'none' } }

  return { state: pushCurrent(selectedState), effect: { kind: 'openFile', path: selected.path } }
}

function doubleClick(state: AppState): { state: AppState; effect: Effect } {
  if (state.current.mode === 'edit') return requestSave(state)

  if (state.current.mode === 'list' && state.current.kind === 'tree') {
    if (state.current.path !== '') {
      return { state, effect: { kind: 'openTree', path: parentPath(state.current.path) } }
    }

    const previous = state.stack.at(-1)
    if (previous) {
      return {
        state: { current: previous, stack: state.stack.slice(0, -1), exitRequested: false },
        effect: { kind: 'none' },
      }
    }

    return { state, effect: { kind: 'openRecent' } }
  }

  const previous = state.stack.at(-1)
  if (previous) {
    return {
      state: { current: previous, stack: state.stack.slice(0, -1), exitRequested: false },
      effect: { kind: 'none' },
    }
  }

  if (state.current.mode === 'list' && state.current.kind === 'recent') {
    // Do NOT exit: shutDownPageContainer blanks the glasses display with no in-app
    // recovery path (simulator drops the active event container). Refresh instead.
    return { state, effect: { kind: 'openRecent' } }
  }

  return { state, effect: { kind: 'none' } }
}

function editInput(state: AppState, ev: Extract<AppEvent, { type: 'editInput' }>): { state: AppState; effect: Effect } {
  const current = state.current
  if (current.mode !== 'edit') return { state, effect: { kind: 'none' } }

  return {
    state: {
      ...state,
      current: {
        ...current,
        draft: ev.draft,
        cursor: ev.cursor,
        composing: ev.composing,
        dirty: current.dirty || ev.draft !== current.draft,
        status: current.status === 'saving' ? current.status : 'editing',
        message: undefined,
        scrollLine: null,
      },
    },
    effect: { kind: 'none' },
  }
}

function imeToggle(state: AppState): { state: AppState; effect: Effect } {
  const current = state.current
  if (current.mode !== 'edit') return { state, effect: { kind: 'none' } }
  const mode = current.ime.mode === 'direct' ? 'kana' : 'direct'
  return imeSetMode(state, mode)
}

function imeSetMode(state: AppState, mode: ImeState['mode']): { state: AppState; effect: Effect } {
  const current = state.current
  if (current.mode !== 'edit') return { state, effect: { kind: 'none' } }
  if (current.ime.mode === mode) return { state, effect: { kind: 'none' } }
  return {
    state: { ...state, current: { ...current, ime: createIme(mode), composing: undefined, message: undefined } },
    effect: { kind: 'none' },
  }
}

function imeKey(state: AppState, key: string): { state: AppState; effect: Effect } {
  const current = state.current
  if (current.mode !== 'edit' || current.ime.mode !== 'kana') return { state, effect: { kind: 'none' } }

  if (current.ime.candidates !== null) {
    if (key === 'ArrowUp') return { state: moveImeSelection(state, -1), effect: { kind: 'none' } }
    if (key === 'ArrowDown') return { state: moveImeSelection(state, 1), effect: { kind: 'none' } }
    if (key === 'Space') return { state: moveImeSelection(state, 1, { wrap: true }), effect: { kind: 'none' } }
    if (/^[1-9]$/.test(key)) return confirmImeCandidate(state, Number(key) - 1)
    if (key === 'Enter') return confirmImeCandidate(state)
    if (key === 'Escape') return cancelIme(state)
  }

  if (key === 'Escape') {
    if (current.ime.reading === '' && current.ime.pending === '' && current.ime.candidates === null) return discardEdit(state)
    return cancelIme(state)
  }
  if (key === 'Enter') return commitImeText(state, current.ime.reading + current.ime.pending)
  if (key === 'F10') return commitImeText(state, current.ime.raw)
  if (key === 'Backspace') return backspaceIme(state)
  if (key === 'Space') {
    if (!current.ime.reading) return { state, effect: { kind: 'none' } }
    return {
      state: { ...state, current: { ...current, ime: { ...current.ime, candidates: null, selected: 0, lookupFailed: false } } },
      effect: { kind: 'imeLookup', text: current.ime.reading },
    }
  }
  if (key.length !== 1) return { state, effect: { kind: 'none' } }

  const converted = appendRomaji({ reading: current.ime.reading, pending: current.ime.pending }, key)
  const nextIme: ImeState = {
    ...current.ime,
    ...converted,
    raw: current.ime.raw + key,
    candidates: null,
    selected: 0,
    lookupFailed: false,
  }
  const nextState = { ...state, current: { ...current, ime: nextIme, composing: imeComposing(nextIme), message: undefined } }
  if (converted.reading !== current.ime.reading && converted.reading.length > 0) {
    return { state: nextState, effect: { kind: 'imeLookup', text: converted.reading } }
  }
  return { state: nextState, effect: { kind: 'none' } }
}

function imeCandidates(
  state: AppState,
  ev: Extract<AppEvent, { type: 'imeCandidates' }>,
): { state: AppState; effect: Effect } {
  const current = state.current
  if (current.mode !== 'edit' || current.ime.mode !== 'kana' || current.ime.reading !== ev.text) {
    return { state, effect: { kind: 'none' } }
  }
  if (ev.error) {
    const nextIme = { ...current.ime, candidates: null, selected: 0, lookupFailed: true }
    return {
      state: { ...state, current: { ...current, ime: nextIme, composing: imeComposing(nextIme) } },
      effect: { kind: 'none' },
    }
  }
  const candidates = ev.candidates.length > 0 ? ev.candidates : [current.ime.reading]
  const nextIme = { ...current.ime, candidates, selected: 0, lookupFailed: false }
  return {
    state: { ...state, current: { ...current, ime: nextIme, composing: imeComposing(nextIme) } },
    effect: { kind: 'none' },
  }
}

function osImeDetected(state: AppState): { state: AppState; effect: Effect } {
  const current = state.current
  if (current.mode !== 'edit') return { state, effect: { kind: 'none' } }
  return {
    state: {
      ...state,
      current: { ...current, status: 'editing', message: 'Turn OFF the OS IME (直接入力にしてください)' },
    },
    effect: { kind: 'none' },
  }
}

function moveImeSelection(state: AppState, delta: number, opts: { wrap?: boolean } = {}): AppState {
  const current = state.current
  if (current.mode !== 'edit' || current.ime.candidates === null) return state
  const length = current.ime.candidates.length
  if (length === 0) return state
  const max = Math.max(0, current.ime.candidates.length - 1)
  const selected = opts.wrap ? (current.ime.selected + delta + length) % length : clamp(current.ime.selected + delta, 0, max)
  return { ...state, current: { ...current, ime: { ...current.ime, selected } } }
}

function confirmImeCandidate(state: AppState, selected = state.current.mode === 'edit' ? state.current.ime.selected : 0): { state: AppState; effect: Effect } {
  const current = state.current
  if (current.mode !== 'edit' || current.ime.candidates === null) return { state, effect: { kind: 'none' } }
  const candidate = current.ime.candidates[clamp(selected, 0, Math.max(0, current.ime.candidates.length - 1))] ?? current.ime.reading
  return commitImeText(state, candidate)
}

function cancelIme(state: AppState): { state: AppState; effect: Effect } {
  const current = state.current
  if (current.mode !== 'edit') return { state, effect: { kind: 'none' } }
  return {
    state: { ...state, current: { ...current, ime: createIme(current.ime.mode), composing: undefined } },
    effect: { kind: 'none' },
  }
}

function backspaceIme(state: AppState): { state: AppState; effect: Effect } {
  const current = state.current
  if (current.mode !== 'edit') return { state, effect: { kind: 'none' } }
  const ime = current.ime
  const nextIme: ImeState =
    ime.pending.length > 0
      ? { ...ime, pending: ime.pending.slice(0, -1), raw: ime.raw.slice(0, -1), candidates: null, selected: 0, lookupFailed: false }
      : { ...ime, reading: ime.reading.slice(0, -1), raw: ime.raw.slice(0, -1), candidates: null, selected: 0, lookupFailed: false }
  return {
    state: { ...state, current: { ...current, ime: nextIme, composing: imeComposing(nextIme) } },
    effect: nextIme.reading ? { kind: 'imeLookup', text: nextIme.reading } : { kind: 'none' },
  }
}

function commitImeText(state: AppState, text: string): { state: AppState; effect: Effect } {
  const current = state.current
  if (current.mode !== 'edit' || text.length === 0) return cancelIme(state)
  const offset = clamp(current.cursor.offset, 0, current.draft.length)
  const draft = `${current.draft.slice(0, offset)}${text}${current.draft.slice(offset)}`
  const cursor = offsetToCursor(draft, offset + text.length)
  return {
    state: {
      ...state,
      current: {
        ...current,
        draft,
        cursor,
        dirty: true,
        composing: undefined,
        scrollLine: null,
        ime: createIme(current.ime.mode),
      },
    },
    effect: { kind: 'none' },
  }
}

function openMirror(state: AppState): { state: AppState; effect: Effect } {
  return {
    state: {
      ...pushCurrent(state),
      current: createMirror('', '', 0, undefined),
    },
    effect: { kind: 'none' },
  }
}

function mirrorUpdate(state: AppState, ev: Extract<AppEvent, { type: 'mirrorUpdate' }>): { state: AppState; effect: Effect } {
  const current = state.current
  if (current.mode !== 'mirror') return { state, effect: { kind: 'none' } }

  return {
    state: {
      ...state,
      current: {
        ...current,
        path: ev.path,
        text: ev.text,
        cursorOffset: ev.cursorOffset,
        composing: ev.composing ?? undefined,
        scrollLine: null,
      },
    },
    effect: { kind: 'none' },
  }
}

function requestSave(state: AppState): { state: AppState; effect: Effect } {
  const current = state.current
  if (current.mode !== 'edit' || current.status === 'saving') return { state, effect: { kind: 'none' } }

  const next: EditState = { ...current, status: 'saving', message: 'Saving...' }
  const effect: Effect = current.isNew
    ? { kind: 'createFile', path: current.path, content: current.draft }
    : { kind: 'saveFile', path: current.path, content: current.draft, baseMtime: current.baseMtime }

  return { state: { ...state, current: next }, effect }
}

function saveDone(state: AppState, mtime: number): { state: AppState; effect: Effect } {
  const current = state.current
  if (current.mode !== 'edit') return { state, effect: { kind: 'none' } }

  return {
    state: {
      ...state,
      current: {
        ...current,
        baseMtime: mtime,
        dirty: false,
        status: 'editing',
        message: 'Saved',
        isNew: false,
      },
    },
    effect: { kind: 'none' },
  }
}

function saveFailed(state: AppState, status: 'conflict' | 'error', message: string): { state: AppState; effect: Effect } {
  const current = state.current
  if (current.mode !== 'edit') return { state, effect: { kind: 'none' } }
  return { state: { ...state, current: { ...current, status, message } }, effect: { kind: 'none' } }
}

function discardEdit(state: AppState): { state: AppState; effect: Effect } {
  const current = state.current
  if (current.mode !== 'edit') return { state, effect: { kind: 'none' } }

  if (current.dirty && current.status !== 'confirm-discard') {
    return {
      state: {
        ...state,
        current: {
          ...current,
          status: 'confirm-discard',
          message: 'Unsaved changes. Click/Esc again to discard.',
        },
      },
      effect: { kind: 'none' },
    }
  }

  const previous = state.stack.at(-1)
  if (!previous) return { state: { ...state, current: createRecentList([]), exitRequested: false }, effect: { kind: 'none' } }
  return { state: { current: previous, stack: state.stack.slice(0, -1), exitRequested: false }, effect: { kind: 'none' } }
}

function createEdit(
  path: string,
  baseMtime: number,
  draft: string,
  cursor: EditState['cursor'],
  isNew: boolean,
): EditState {
  return {
    mode: 'edit',
    title: fileName(path) || 'EDIT',
    path,
    baseMtime,
    draft,
    dirty: false,
    cursor,
    status: 'editing',
    scrollLine: null,
    isNew,
    ime: createIme('direct'),
  }
}

function createMirror(path: string, text: string, cursorOffset: number, composing: string | undefined): MirrorState {
  return {
    mode: 'mirror',
    title: 'MIRROR',
    path,
    text,
    cursorOffset,
    composing,
    scrollLine: null,
  }
}

function createIme(mode: ImeState['mode']): ImeState {
  return { mode, reading: '', pending: '', raw: '', candidates: null, selected: 0, lookupFailed: false }
}

function imeComposing(ime: ImeState): string | undefined {
  const text = `${ime.reading}${ime.pending}`
  return text.length > 0 ? text : undefined
}

function offsetToCursor(draft: string, rawOffset: number): EditState['cursor'] {
  const offset = clamp(rawOffset, 0, draft.length)
  const before = draft.slice(0, offset)
  const lines = before.split('\n')
  return {
    offset,
    line: lines.length,
    col: (lines.at(-1) ?? '').length + 1,
  }
}

function moveCursorByLogicalLine(draft: string, cursor: EditState['cursor'], delta: number): EditState['cursor'] {
  const starts = lineStartOffsets(draft)
  const currentLine = clamp(cursor.line - 1, 0, starts.length - 1)
  const targetLine = clamp(currentLine + delta, 0, starts.length - 1)
  if (targetLine === currentLine) return cursor

  const targetStart = starts[targetLine]
  const targetEnd = logicalLineEnd(draft, targetStart)
  const targetLength = targetEnd - targetStart
  const targetCol = clamp(cursor.col, 1, targetLength + 1)
  return {
    offset: targetStart + targetCol - 1,
    line: targetLine + 1,
    col: targetCol,
  }
}

function lineStartOffsets(text: string): number[] {
  const starts = [0]
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] === '\n') starts.push(index + 1)
  }
  return starts
}

function logicalLineEnd(text: string, start: number): number {
  const newline = text.indexOf('\n', start)
  return newline === -1 ? text.length : newline
}

function pushCurrent(state: AppState): AppState {
  return { ...state, stack: [...state.stack, state.current], exitRequested: false }
}

function entryToListItem(entry: VaultEntry): ListItem {
  return {
    label: entry.name,
    kind: entry.type,
    path: entry.path,
  }
}

function fileName(path: string): string {
  const parts = path.split('/').filter(Boolean)
  return parts.at(-1) ?? path
}

function parentPath(path: string): string {
  const parts = path.split('/').filter(Boolean)
  parts.pop()
  return parts.join('/')
}

function isMarkdownPath(path: string): boolean {
  return path.toLowerCase().endsWith('.md')
}

function clamp(value: number, min: number, max: number): number {
  if (max < min) return min
  return Math.min(max, Math.max(min, value))
}
