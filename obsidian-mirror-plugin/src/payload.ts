export interface MirrorPayload {
  type: 'mirror';
  path: string;
  text: string;
  cursorOffset: number;
  composing: string | null;
  ts: number;
}

export type CompositionInput =
  | { type: 'compositionstart'; data?: string | null }
  | { type: 'compositionupdate'; data?: string | null }
  | { type: 'compositionend'; data?: string | null };

export function buildMirrorPayload(
  path: string,
  text: string,
  cursorOffset: number,
  composing: string | null,
  now: () => number = Date.now,
): MirrorPayload {
  return {
    type: 'mirror',
    path,
    text,
    cursorOffset: clampOffset(cursorOffset, text.length),
    composing,
    ts: now(),
  };
}

export function composingReducer(_current: string | null, event: CompositionInput): string | null {
  if (event.type === 'compositionend') return null;
  return event.data ?? '';
}

function clampOffset(offset: number, textLength: number): number {
  if (!Number.isFinite(offset)) return 0;
  return Math.min(textLength, Math.max(0, Math.trunc(offset)));
}
