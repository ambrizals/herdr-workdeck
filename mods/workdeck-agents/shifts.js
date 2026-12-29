// How far each item of a column was from where it is now (px), after items came, went or changed places.
export function shifts(before, after, heights, gap = 0, unknown = 33) {
  const at = (keys) => { let y = 0; const out = new Map(); for (const k of keys) { out.set(k, y); y += (heights.get(k) ?? unknown) + gap; } return out; };
  const was = at(before), is = at(after), moved = new Map();
  for (const [k, y] of is) if (was.has(k) && Math.abs(was.get(k) - y) > 1) moved.set(k, was.get(k) - y);
  return moved;
}
