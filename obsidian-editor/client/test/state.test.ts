import { describe, expect, it } from 'vitest'
import { createInitialState, reduce, type AppState, type EditState } from '../src/state'
import type { VaultEntry } from '../src/api'

const recentEntries: VaultEntry[] = [
  { name: 'a.md', path: 'a.md', type: 'file', mtime: 3, size: 10 },
  { name: 'b.md', path: 'b.md', type: 'file', mtime: 2, size: 10 },
]

const treeEntries: VaultEntry[] = [
  { name: 'folder', path: 'folder', type: 'dir', mtime: 3, size: 0 },
  { name: 'note.md', path: 'note.md', type: 'file', mtime: 2, size: 10 },
]

function loadedRecent(): AppState {
  return reduce(createInitialState(), { type: 'loadedRecent', entries: recentEntries }).state
}

describe('state reducer', () => {
  it('moves RECENT selection down and clamps at the bottom', () => {
    const first = reduce(loadedRecent(), { type: 'scrollDown' }).state
    expect(first.current.mode).toBe('list')
    if (first.current.mode === 'list') expect(first.current.selectedIndex).toBe(1)

    const second = reduce(first, { type: 'scrollDown' }).state
    const third = reduce(second, { type: 'scrollDown' }).state
    const fourth = reduce(third, { type: 'scrollDown' }).state
    if (fourth.current.mode === 'list') expect(fourth.current.selectedIndex).toBe(3)
  })

  it('injects the Obsidian mirror item near the top of RECENT', () => {
    const state = loadedRecent()

    expect(state.current.mode).toBe('list')
    if (state.current.mode === 'list') {
      expect(state.current.items[0]).toMatchObject({ label: '[Browse vault...]', kind: 'browse-root' })
      expect(state.current.items[1]).toMatchObject({ label: '[Obsidian mirror]', kind: 'mirror' })
    }
  })

  it('opens TREE root when clicking RECENT browse item', () => {
    const result = reduce(loadedRecent(), { type: 'click' })
    expect(result.effect).toEqual({ kind: 'openTree', path: '' })
    expect(result.state.stack).toHaveLength(1)
  })

  it('pushes stack and requests child TREE when clicking a directory', () => {
    const clicked = reduce(loadedRecent(), { type: 'click' })
    const tree = reduce(clicked.state, { type: 'loadedTree', path: '', entries: treeEntries }).state
    const result = reduce(tree, { type: 'click' })
    expect(result.effect).toEqual({ kind: 'openTree', path: 'folder' })
    expect(result.state.stack).toHaveLength(2)
  })

  it('pushes stack and requests a file open when clicking a file', () => {
    const clicked = reduce(loadedRecent(), { type: 'click' })
    const tree = reduce(clicked.state, { type: 'loadedTree', path: '', entries: treeEntries }).state
    const selectedFile = reduce(tree, { type: 'scrollDown' }).state
    const result = reduce(selectedFile, { type: 'click' })
    expect(result.effect).toEqual({ kind: 'openFile', path: 'note.md' })
    expect(result.state.stack).toHaveLength(2)
  })

  it('hides non-markdown files from tree lists and refuses to open them defensively', () => {
    const clicked = reduce(loadedRecent(), { type: 'click' })
    const tree = reduce(clicked.state, {
      type: 'loadedTree',
      path: '',
      entries: [...treeEntries, { name: 'image.png', path: 'image.png', type: 'file', mtime: 1, size: 100 }],
    }).state

    expect(tree.current.mode).toBe('list')
    if (tree.current.mode === 'list') {
      expect(tree.current.items.map(item => item.label)).toEqual(['folder', 'note.md'])
    }

    const unsafe: AppState = {
      ...tree,
      current: {
        mode: 'list',
        kind: 'tree',
        title: 'TREE',
        path: '',
        items: [{ label: 'image.png', kind: 'file', path: 'image.png' }],
        selectedIndex: 0,
      },
    }
    const result = reduce(unsafe, { type: 'click' })
    expect(result.effect).toEqual({ kind: 'none' })
    expect(result.state.stack).toHaveLength(tree.stack.length)
  })

  it('loadedFile opens EDIT directly and preserves frontmatter', () => {
    const rawContent = '---\ntitle: Raw\n---\n# Body'
    const result = reduce(loadedRecent(), {
      type: 'loadedFile',
      path: 'a.md',
      rawContent,
      mtime: 99,
    })

    expect(result.effect).toEqual({ kind: 'none' })
    expect(result.state.current.mode).toBe('edit')
    if (result.state.current.mode === 'edit') {
      expect(result.state.current.draft).toBe(rawContent)
      expect(result.state.current.baseMtime).toBe(99)
      expect(result.state.current.cursor).toEqual({ offset: 0, line: 1, col: 1 })
      expect(result.state.current.dirty).toBe(false)
    }
  })

  it('syncs LIST selection from listSelect and ignores it outside LIST', () => {
    const result = reduce(loadedRecent(), { type: 'listSelect', index: 2 })

    expect(result.effect).toEqual({ kind: 'none' })
    expect(result.state.current.mode).toBe('list')
    if (result.state.current.mode === 'list') expect(result.state.current.selectedIndex).toBe(2)

    const edit = openEdit()
    const editResult = reduce(edit, { type: 'listSelect', index: 2 })
    expect(editResult.state.current).toEqual(edit.current)
    expect(editResult.effect).toEqual({ kind: 'none' })
  })

  it('clicking the mirror item requests the openMirror effect', () => {
    const selectedMirror = reduce(loadedRecent(), { type: 'scrollDown' }).state
    const result = reduce(selectedMirror, { type: 'click', index: 99 })

    expect(result.effect).toEqual({ kind: 'openMirror' })
    expect(result.state.current.mode).toBe('list')
    if (result.state.current.mode === 'list') expect(result.state.current.selectedIndex).toBe(1)
  })

  it('openMirror enters mirror mode and mirrorUpdate resets scroll follow', () => {
    const mirror = reduce(loadedRecent(), { type: 'openMirror' }).state
    const result = reduce(mirror, {
      type: 'mirrorUpdate',
      path: 'notes/a.md',
      text: 'hello',
      cursorOffset: 3,
      composing: 'lo',
    })

    expect(result.state.current.mode).toBe('mirror')
    if (result.state.current.mode === 'mirror') {
      expect(result.state.current.path).toBe('notes/a.md')
      expect(result.state.current.text).toBe('hello')
      expect(result.state.current.cursorOffset).toBe(3)
      expect(result.state.current.composing).toBe('lo')
      expect(result.state.current.scrollLine).toBeNull()
    }
  })

  it('doubleClick from mirror mode pops back to the stack', () => {
    const initial = loadedRecent()
    const mirror = reduce(initial, { type: 'openMirror' }).state
    const result = reduce(mirror, { type: 'doubleClick' })

    expect(result.effect).toEqual({ kind: 'none' })
    expect(result.state.current).toEqual(initial.current)
    expect(result.state.stack).toHaveLength(0)
  })

  it('restores the previous list state on doubleClick when stack is not empty', () => {
    const initial = loadedRecent()
    const clicked = reduce(initial, { type: 'click' })
    const tree = reduce(clicked.state, { type: 'loadedTree', path: '', entries: treeEntries }).state
    const result = reduce(tree, { type: 'doubleClick' })
    expect(result.state.current).toEqual(initial.current)
    expect(result.state.stack).toHaveLength(0)
  })

  it('requests parent TREE on doubleClick from a nested tree path', () => {
    const state: AppState = {
      current: {
        mode: 'list',
        kind: 'tree',
        title: 'TREE',
        path: 'a/b',
        items: [],
        selectedIndex: 0,
      },
      stack: [],
      exitRequested: false,
    }

    const result = reduce(state, { type: 'doubleClick' })

    expect(result.state).toBe(state)
    expect(result.effect).toEqual({ kind: 'openTree', path: 'a' })
  })

  it('requests RECENT reload on TREE root or RECENT doubleClick with an empty stack', () => {
    const treeRoot: AppState = {
      current: {
        mode: 'list',
        kind: 'tree',
        title: 'TREE',
        path: '',
        items: [],
        selectedIndex: 0,
      },
      stack: [],
      exitRequested: false,
    }

    expect(reduce(treeRoot, { type: 'doubleClick' }).effect).toEqual({ kind: 'openRecent' })
    expect(reduce(loadedRecent(), { type: 'doubleClick' }).effect).toEqual({ kind: 'openRecent' })
  })

  it('marks editInput dirty, stores cursor/composition, and resets scroll follow', () => {
    const edit = { ...openEdit(), current: { ...(openEdit().current as EditState), scrollLine: 3 } }
    const result = reduce(edit, {
      type: 'editInput',
      draft: 'hello',
      cursor: { offset: 5, line: 1, col: 6 },
      composing: 'かな',
    })

    expect(result.state.current.mode).toBe('edit')
    if (result.state.current.mode === 'edit') {
      expect(result.state.current.dirty).toBe(true)
      expect(result.state.current.cursor).toEqual({ offset: 5, line: 1, col: 6 })
      expect(result.state.current.composing).toBe('かな')
      expect(result.state.current.scrollLine).toBeNull()
    }
  })

  it('moves the EDIT cursor by logical lines while preserving column as much as possible', () => {
    const editCurrent: EditState = {
      mode: 'edit',
      title: 'note.md',
      path: 'note.md',
      baseMtime: 1,
      draft: 'abc\ndefg\nz',
      dirty: false,
      cursor: { offset: 1, line: 1, col: 2 },
      status: 'editing',
      scrollLine: null,
      ime: directIme(),
    }
    const state: AppState = { current: editCurrent, stack: [], exitRequested: false }

    const down = reduce(state, { type: 'scrollDown' }).state
    expect(down.current.mode).toBe('edit')
    if (down.current.mode === 'edit') expect(down.current.cursor).toEqual({ offset: 5, line: 2, col: 2 })

    const clampedToShortLine = reduce(down, { type: 'scrollDown' }).state
    expect(clampedToShortLine.current.mode).toBe('edit')
    if (clampedToShortLine.current.mode === 'edit') expect(clampedToShortLine.current.cursor).toEqual({ offset: 10, line: 3, col: 2 })
  })

  it('EDIT click closes clean files immediately and dirty files after confirmation', () => {
    const clean = openEdit()
    const cleanResult = reduce(clean, { type: 'click' })
    expect(cleanResult.state.current.mode).toBe('list')

    const dirty = reduce(openEdit(), {
      type: 'editInput',
      draft: 'changed',
      cursor: { offset: 7, line: 1, col: 8 },
    }).state

    const confirm = reduce(dirty, { type: 'click' })
    expect(confirm.state.current.mode).toBe('edit')
    if (confirm.state.current.mode === 'edit') {
      expect(confirm.state.current.status).toBe('confirm-discard')
      expect(confirm.state.current.message).toBe('Unsaved changes. Click/Esc again to discard.')
    }

    const discarded = reduce(confirm.state, { type: 'click' })
    expect(discarded.state.current.mode).toBe('list')
  })

  it('EDIT doubleClick requests saveFile or createFile', () => {
    const edit = reduce(openEdit(), {
      type: 'editInput',
      draft: 'changed',
      cursor: { offset: 7, line: 1, col: 8 },
    }).state
    const save = reduce(edit, { type: 'doubleClick' })

    expect(save.effect).toEqual({ kind: 'saveFile', path: 'a.md', content: 'changed', baseMtime: 99 })

    const created = reduce(reduce(loadedRecent(), { type: 'startNewFile', path: 'drafts/new.md' }).state, { type: 'doubleClick' })
    expect(created.effect).toEqual({ kind: 'createFile', path: 'drafts/new.md', content: '' })
  })

  it('kana IME inputs reading, looks up candidates, moves selection, commits, and clears IME state', () => {
    const kana = reduce(openEdit(), { type: 'imeToggle' }).state
    const pending = reduce(kana, { type: 'imeKey', key: 'k' })
    expect(pending.effect).toEqual({ kind: 'none' })
    expect(pending.state.current.mode).toBe('edit')
    if (pending.state.current.mode === 'edit') {
      expect(pending.state.current.ime.pending).toBe('k')
      expect(pending.state.current.composing).toBe('k')
    }

    const lookup = reduce(pending.state, { type: 'imeKey', key: 'a' })
    expect(lookup.effect).toEqual({ kind: 'imeLookup', text: 'か' })
    expect(lookup.state.current.mode).toBe('edit')
    if (lookup.state.current.mode === 'edit') {
      expect(lookup.state.current.ime.reading).toBe('か')
      expect(lookup.state.current.composing).toBe('か')
    }

    const candidates = reduce(lookup.state, { type: 'imeCandidates', text: 'か', candidates: ['蚊', '課'] }).state
    expect(candidates.current.mode).toBe('edit')
    if (candidates.current.mode === 'edit') {
      expect(candidates.current.ime.candidates).toEqual(['蚊', '課'])
      expect(candidates.current.ime.selected).toBe(0)
    }

    const selected = reduce(candidates, { type: 'scrollDown' }).state
    expect(selected.current.mode).toBe('edit')
    if (selected.current.mode === 'edit') expect(selected.current.ime.selected).toBe(1)

    const committed = reduce(selected, { type: 'click' }).state
    expect(committed.current.mode).toBe('edit')
    if (committed.current.mode === 'edit') {
      expect(committed.current.draft).toBe('課raw')
      expect(committed.current.cursor).toEqual({ offset: 1, line: 1, col: 2 })
      expect(committed.current.dirty).toBe(true)
      expect(committed.current.composing).toBeUndefined()
      expect(committed.current.ime).toEqual({ ...directIme(), mode: 'kana' })
    }
  })

  it('imeSetMode switches to kana and resets IME state when the mode changes', () => {
    const result = reduce(openEdit(), { type: 'imeSetMode', mode: 'kana' })

    expect(result.effect).toEqual({ kind: 'none' })
    expect(result.state.current.mode).toBe('edit')
    if (result.state.current.mode === 'edit') {
      expect(result.state.current.ime).toEqual({ ...directIme(), mode: 'kana' })
      expect(result.state.current.composing).toBeUndefined()
    }
  })

  it('imeSetMode leaves an active composition untouched when setting the same mode', () => {
    const kana = reduce(openEdit(), { type: 'imeSetMode', mode: 'kana' }).state
    const composing = reduce(kana, { type: 'imeKey', key: 'k' }).state
    const result = reduce(composing, { type: 'imeSetMode', mode: 'kana' })

    expect(result.state).toBe(composing)
    expect(result.effect).toEqual({ kind: 'none' })
    expect(result.state.current.mode).toBe('edit')
    if (result.state.current.mode === 'edit') {
      expect(result.state.current.ime.pending).toBe('k')
      expect(result.state.current.composing).toBe('k')
    }
  })

  it('imeSetMode clears active composition when switching to direct', () => {
    const kana = reduce(openEdit(), { type: 'imeSetMode', mode: 'kana' }).state
    const composing = reduce(kana, { type: 'imeKey', key: 'k' }).state
    const result = reduce(composing, { type: 'imeSetMode', mode: 'direct' })

    expect(result.effect).toEqual({ kind: 'none' })
    expect(result.state.current.mode).toBe('edit')
    if (result.state.current.mode === 'edit') {
      expect(result.state.current.ime).toEqual(directIme())
      expect(result.state.current.composing).toBeUndefined()
    }
  })

  it('imeSetMode is a no-op outside EDIT mode', () => {
    const state = loadedRecent()
    const result = reduce(state, { type: 'imeSetMode', mode: 'kana' })

    expect(result.state).toBe(state)
    expect(result.effect).toEqual({ kind: 'none' })
  })

  it('kana IME supports arrow selection, enter commit, and cancel without editing draft', () => {
    const lookup = reduce(reduce(reduce(openEdit(), { type: 'imeToggle' }).state, { type: 'imeKey', key: 'k' }).state, {
      type: 'imeKey',
      key: 'a',
    }).state
    const candidates = reduce(lookup, { type: 'imeCandidates', text: 'か', candidates: ['蚊', '課'] }).state
    const selected = reduce(candidates, { type: 'imeKey', key: 'ArrowDown' }).state
    const committed = reduce(selected, { type: 'imeKey', key: 'Enter' }).state

    expect(committed.current.mode).toBe('edit')
    if (committed.current.mode === 'edit') expect(committed.current.draft).toBe('課raw')

    const active = reduce(candidates, { type: 'doubleClick' }).state
    expect(active.current.mode).toBe('edit')
    if (active.current.mode === 'edit') {
      expect(active.current.draft).toBe('raw')
      expect(active.current.ime.candidates).toBeNull()
      expect(active.current.composing).toBeUndefined()
    }
  })

  it('kana IME Space moves candidate selection forward and wraps to the first candidate', () => {
    const candidates = reduce(kanaCandidateState(), { type: 'imeKey', key: 'Space' }).state
    expect(candidates.current.mode).toBe('edit')
    if (candidates.current.mode === 'edit') expect(candidates.current.ime.selected).toBe(1)

    const atEnd = kanaCandidateState()
    if (atEnd.current.mode === 'edit') atEnd.current.ime.selected = 2
    const wrapped = reduce(atEnd, { type: 'imeKey', key: 'Space' }).state
    expect(wrapped.current.mode).toBe('edit')
    if (wrapped.current.mode === 'edit') expect(wrapped.current.ime.selected).toBe(0)
  })

  it('kana IME candidate scrolls change selection without moving the editor cursor or viewport', () => {
    const state = kanaCandidateState({ cursor: { offset: 1, line: 1, col: 2 }, scrollLine: 3 })
    const down = reduce(state, { type: 'scrollDown' }).state

    expect(down.current.mode).toBe('edit')
    if (down.current.mode === 'edit') {
      expect(down.current.ime.selected).toBe(1)
      expect(down.current.cursor).toEqual({ offset: 1, line: 1, col: 2 })
      expect(down.current.scrollLine).toBe(3)
    }

    const up = reduce(down, { type: 'scrollUp' }).state
    expect(up.current.mode).toBe('edit')
    if (up.current.mode === 'edit') {
      expect(up.current.ime.selected).toBe(0)
      expect(up.current.cursor).toEqual({ offset: 1, line: 1, col: 2 })
      expect(up.current.scrollLine).toBe(3)
    }
  })

  it('returns scrollDown to normal cursor movement after confirming an IME candidate', () => {
    const committed = reduce(kanaCandidateState({ draft: 'raw\nnext' }), { type: 'click' }).state
    const moved = reduce(committed, { type: 'scrollDown' }).state

    expect(moved.current.mode).toBe('edit')
    if (moved.current.mode === 'edit') {
      expect(moved.current.ime.candidates).toBeNull()
      expect(moved.current.cursor.line).toBe(2)
      expect(moved.current.cursor.col).toBe(2)
      expect(moved.current.scrollLine).toBeNull()
    }
  })

  it('marks IME lookup failures without opening candidates and clears the flag on success', () => {
    const lookup = reduce(reduce(reduce(openEdit(), { type: 'imeToggle' }).state, { type: 'imeKey', key: 'k' }).state, {
      type: 'imeKey',
      key: 'a',
    }).state
    const failed = reduce(lookup, { type: 'imeCandidates', text: 'か', candidates: [], error: true }).state

    expect(failed.current.mode).toBe('edit')
    if (failed.current.mode === 'edit') {
      expect(failed.current.ime.candidates).toBeNull()
      expect(failed.current.ime.lookupFailed).toBe(true)
      expect(failed.current.composing).toBe('か')
    }

    const recovered = reduce(failed, { type: 'imeCandidates', text: 'か', candidates: ['蚊'] }).state
    expect(recovered.current.mode).toBe('edit')
    if (recovered.current.mode === 'edit') {
      expect(recovered.current.ime.candidates).toEqual(['蚊'])
      expect(recovered.current.ime.lookupFailed).toBe(false)
    }
  })

  it('kana IME empty Escape falls through to discardEdit so the editor can close', () => {
    const kana = reduce(openEdit(), { type: 'imeToggle' }).state
    const result = reduce(kana, { type: 'imeKey', key: 'Escape' })

    expect(result.effect).toEqual({ kind: 'none' })
    expect(result.state.current.mode).toBe('list')
  })

  it('saveDone clears dirty and saveFailed keeps draft with status', () => {
    const saving = reduce(openEdit(), { type: 'requestSave' }).state
    const saved = reduce(saving, { type: 'saveDone', mtime: 123 })

    expect(saved.state.current.mode).toBe('edit')
    if (saved.state.current.mode === 'edit') {
      expect(saved.state.current.dirty).toBe(false)
      expect(saved.state.current.baseMtime).toBe(123)
      expect(saved.state.current.status).toBe('editing')
    }

    const dirty = reduce(openEdit(), {
      type: 'editInput',
      draft: 'changed',
      cursor: { offset: 7, line: 1, col: 8 },
    }).state
    const failed = reduce(dirty, { type: 'saveFailed', status: 'conflict', message: 'reload' })

    expect(failed.state.current.mode).toBe('edit')
    if (failed.state.current.mode === 'edit') {
      expect(failed.state.current.status).toBe('conflict')
      expect(failed.state.current.draft).toBe('changed')
      expect(failed.state.current.message).toBe('reload')
    }
  })

  it('MIRROR scroll moves the viewport and mirrorUpdate returns to cursor follow', () => {
    const mirrorCurrent = {
      mode: 'mirror' as const,
      title: 'MIRROR' as const,
      path: 'note.md',
      text: Array.from({ length: 20 }, (_, index) => `line-${index}`).join('\n'),
      cursorOffset: 0,
      scrollLine: null,
    }
    const state: AppState = { current: mirrorCurrent, stack: [], exitRequested: false }

    const down = reduce(state, { type: 'scrollDown' }).state
    expect(down.current.mode).toBe('mirror')
    if (down.current.mode === 'mirror') expect(down.current.scrollLine).toBe(1)

    const updated = reduce(down, { type: 'mirrorUpdate', path: 'note.md', text: 'new', cursorOffset: 0, composing: null }).state
    expect(updated.current.mode).toBe('mirror')
    if (updated.current.mode === 'mirror') expect(updated.current.scrollLine).toBeNull()
  })
})

function openEdit(): AppState {
  const requested = reduce(loadedRecent(), { type: 'click', index: 2 })
  return reduce(requested.state, {
    type: 'loadedFile',
    path: 'a.md',
    rawContent: 'raw',
    mtime: 99,
  }).state
}

function kanaCandidateState(overrides: Partial<EditState> = {}): AppState {
  return {
    current: {
      mode: 'edit',
      title: 'note.md',
      path: 'note.md',
      baseMtime: 1,
      draft: 'raw',
      dirty: false,
      cursor: { offset: 0, line: 1, col: 1 },
      status: 'editing',
      scrollLine: null,
      ime: {
        mode: 'kana',
        reading: 'か',
        pending: '',
        raw: 'ka',
        candidates: ['蚊', '課', '可'],
        selected: 0,
        lookupFailed: false,
      },
      composing: 'か',
      ...overrides,
    },
    stack: [],
    exitRequested: false,
  }
}

function directIme() {
  return { mode: 'direct' as const, reading: '', pending: '', raw: '', candidates: null, selected: 0, lookupFailed: false }
}
