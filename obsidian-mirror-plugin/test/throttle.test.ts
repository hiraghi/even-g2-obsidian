import { describe, expect, it } from 'vitest';
import { throttleDelay } from '../src/throttle';

describe('throttleDelay', () => {
  it('returns zero when the interval has already elapsed', () => {
    expect(throttleDelay(0, 100, 60)).toBe(0);
    expect(throttleDelay(0, 1000, 60)).toBe(0);
  });

  it('returns the remaining interval when called too early', () => {
    expect(throttleDelay(80, 110, 60)).toBe(30);
  });

  it('never returns a negative delay', () => {
    expect(throttleDelay(100, 100, 60)).toBe(60);
    expect(throttleDelay(100, 170, 60)).toBe(0);
  });
});
