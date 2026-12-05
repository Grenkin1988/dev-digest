/** A copy of `arr` with the item at `from` moved to `to` (clamped; out-of-range `from` is a no-op). */
export function moveItem<T>(arr: T[], from: number, to: number): T[] {
  if (from < 0 || from >= arr.length) return arr;
  const target = Math.max(0, Math.min(arr.length - 1, to));
  if (target === from) return arr;
  const next = arr.slice();
  const [item] = next.splice(from, 1);
  next.splice(target, 0, item!);
  return next;
}
