// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest'
import { mountEditor, type EditorHandle } from '../src/editor'
import { moveOffsetByG2Line } from '../src/glasses'

let editor: EditorHandle | null = null

afterEach(() => {
  editor?.unmount()
  editor = null
  document.body.innerHTML = ''
  window.localStorage.clear()
  vi.restoreAllMocks()
})

describe('mountEditor DOM behavior', () => {
  it('focuses the textarea synchronously after mount', () => {
    const container = document.createElement('div')
    document.body.append(container)

    editor = mountEditor(
      container,
      { path: 'note.md', baseMtime: 1, content: 'body', cursorOffset: 0 },
      {
        onInput: () => undefined,
        onSave: () => undefined,
        onDiscard: () => undefined,
      },
    )

    const textarea = container.querySelector('textarea')
    expect(textarea).not.toBeNull()
    expect(document.activeElement).toBe(textarea)
  })

  it('toggles and routes kana IME keys without mutating the textarea', () => {
    const container = document.createElement('div')
    document.body.append(container)
    const onImeToggle = vi.fn()
    const onImeKey = vi.fn()

    editor = mountEditor(
      container,
      { path: 'note.md', baseMtime: 1, content: 'body', cursorOffset: 0 },
      {
        onInput: () => undefined,
        onSave: () => undefined,
        onDiscard: () => undefined,
        onImeToggle,
        onImeKey,
      },
    )

    const textarea = container.querySelector('textarea')
    expect(textarea).not.toBeNull()
    if (!textarea) return

    textarea.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', ctrlKey: true, bubbles: true, cancelable: true }))
    editor.setImeMode('kana')
    textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', bubbles: true, cancelable: true }))
    editor.setImeCandidatesVisible(true)
    textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }))

    expect(onImeToggle).toHaveBeenCalledOnce()
    expect(onImeKey).toHaveBeenNthCalledWith(1, 'k')
    expect(onImeKey).toHaveBeenNthCalledWith(2, 'ArrowDown')
    expect(textarea.value).toBe('body')
  })

  it('updates the companion IME mode indicator when mode changes', () => {
    const container = document.createElement('div')
    document.body.append(container)

    editor = mountEditor(
      container,
      { path: 'note.md', baseMtime: 1, content: 'body', cursorOffset: 0 },
      {
        onInput: () => undefined,
        onSave: () => undefined,
        onDiscard: () => undefined,
      },
    )

    const indicator = container.querySelector('.editor-ime-mode')
    expect(indicator).not.toBeNull()
    expect(indicator?.textContent).toBe('A')

    editor.setImeMode('kana')
    expect(indicator?.textContent).toBe('あ')

    editor.setImeMode('direct')
    expect(indicator?.textContent).toBe('A')
  })

  it('moves ArrowDown by G2 wrapped line units and emits the selection', () => {
    const container = document.createElement('div')
    document.body.append(container)
    const onInput = vi.fn()
    const content = 'abc\ndef'

    editor = mountEditor(
      container,
      { path: 'note.md', baseMtime: 1, content, cursorOffset: 1 },
      {
        onInput,
        onSave: () => undefined,
        onDiscard: () => undefined,
      },
    )

    const textarea = container.querySelector('textarea')
    expect(textarea).not.toBeNull()
    if (!textarea) return

    textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }))

    const expectedOffset = moveOffsetByG2Line(content, 1, 1)
    expect(textarea.selectionStart).toBe(expectedOffset)
    expect(onInput).toHaveBeenCalledWith({
      draft: content,
      cursor: { offset: expectedOffset, line: 2, col: 2 },
      composing: undefined,
    })
  })
})
