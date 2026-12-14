/**
 * Two-finger pinch on an element: calls `step(+1)` when the fingers spread by
 * about a third and `step(-1)` when they close, so a stepped zoom works with
 * touch the way the mouse wheel does.
 */
export function pinchZoom(el: HTMLElement, step: (dir: 1 | -1) => void): void {
  const pts = new Map<number, { x: number; y: number }>();
  let base = 0;
  const dist = () => {
    const [a, b] = [...pts.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };
  el.style.touchAction = 'none';
  el.addEventListener('pointerdown', (e) => {
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 2) base = dist();
  });
  el.addEventListener('pointermove', (e) => {
    const p = pts.get(e.pointerId);
    if (!p) return;
    p.x = e.clientX;
    p.y = e.clientY;
    if (pts.size !== 2 || base <= 0) return;
    const d = dist();
    if (d > base * 1.3) {
      step(1);
      base = d;
    } else if (d < base / 1.3) {
      step(-1);
      base = d;
    }
  });
  const end = (e: PointerEvent) => {
    pts.delete(e.pointerId);
    base = 0;
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
}
