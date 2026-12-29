// How wide each color of the usage meter is drawn. `parts`: [[amount, color], ...] in order; `width`: the
// filled part of the bar. A round end needs END px, or it turns square; a middle piece at least MID.
// What doesn't fit is left out, smallest first, and the others take its room: a short bar has
// fewer colors, down to one round dot. The tooltip still has all the amounts.
export const END = 16, MID = 6, GAP = 2;
const least = (n, i) => (n === 1 || i === 0 || i === n - 1 ? END : MID);
export function pieces(parts, width) {
  const full = Math.max(END, width);
  let list = parts.filter((p) => p[0] > 0);
  const need = (l) => l.reduce((sum, _p, i) => sum + least(l.length, i), GAP * (l.length - 1));
  // Also left out: a color under 3 % of what is filled.
  const all = list.reduce((sum, p) => sum + p[0], 0);
  const drop = () => { const min = Math.min(...list.map((p) => p[0])); list.splice(list.findIndex((p) => p[0] === min), 1); };
  while (list.length > 1 && (need(list) > full || Math.min(...list.map((p) => p[0])) < all * 0.03)) drop();
  if (!list.length) return [];
  // Each gets its least, or its share when that is more.
  const room = full - GAP * (list.length - 1), out = list.map(() => null);
  for (;;) {
    const free = list.map((_p, i) => i).filter((i) => out[i] === null);
    const left = room - out.reduce((sum, w) => sum + (w ?? 0), 0), sum = free.reduce((x, i) => x + list[i][0], 0);
    const small = free.filter((i) => left * list[i][0] / sum < least(list.length, i));
    if (!small.length || small.length === free.length) { for (const i of free) out[i] = left * list[i][0] / sum; break; }
    for (const i of small) out[i] = least(list.length, i);
  }
  return list.map((p, i) => ({ color: p[1], width: out[i] }));
}
