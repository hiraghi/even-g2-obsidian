import { describe, expect, it } from 'vitest';
import { buildMirrorPayload, composingReducer } from '../src/payload';

describe('buildMirrorPayload', () => {
  it('builds the mirror protocol payload with a timestamp', () => {
    expect(buildMirrorPayload('a.md', 'hello', 2, 'か', () => 123)).toEqual({
      type: 'mirror',
      path: 'a.md',
      text: 'hello',
      cursorOffset: 2,
      composing: 'か',
      ts: 123,
    });
  });

  it('clamps invalid cursor offsets to the text bounds', () => {
    expect(buildMirrorPayload('a.md', 'hello', -10, null, () => 1).cursorOffset).toBe(0);
    expect(buildMirrorPayload('a.md', 'hello', 99, null, () => 1).cursorOffset).toBe(5);
    expect(buildMirrorPayload('a.md', 'hello', Number.NaN, null, () => 1).cursorOffset).toBe(0);
  });
});

describe('composingReducer', () => {
  it('tracks composition data until compositionend clears it', () => {
    let composing: string | null = null;
    composing = composingReducer(composing, { type: 'compositionstart', data: '' });
    expect(composing).toBe('');

    composing = composingReducer(composing, { type: 'compositionupdate', data: 'か' });
    expect(composing).toBe('か');

    composing = composingReducer(composing, { type: 'compositionupdate', data: 'かな' });
    expect(composing).toBe('かな');

    composing = composingReducer(composing, { type: 'compositionend', data: 'かな' });
    expect(composing).toBeNull();
  });
});
