import { describe, expect, it } from 'vitest'
import { appendRomaji, type RomajiState } from '../src/romaji'

describe('appendRomaji', () => {
  it.each([
    ['ka', 'か'],
    ['kya', 'きゃ'],
    ['kka', 'っか'],
    ["n'", 'ん'],
    ['nn', 'ん'],
    ['shi', 'し'],
    ['si', 'し'],
    ['tsu', 'つ'],
    ['tu', 'つ'],
    ['fu', 'ふ'],
    ['hu', 'ふ'],
    ['-', 'ー'],
  ])('converts %s to %s', (source, expected) => {
    expect(type(source).reading).toBe(expected)
  })

  it('keeps an unfinished consonant pending', () => {
    expect(type('k')).toEqual({ reading: '', pending: 'k' })
  })
})

function type(source: string): RomajiState {
  let state: RomajiState = { reading: '', pending: '' }
  for (const char of source) state = appendRomaji(state, char)
  return state
}
