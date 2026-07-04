export function throttleDelay(lastFireAt: number, now: number, intervalMs: number): number {
  return Math.max(0, intervalMs - (now - lastFireAt));
}
