// Where boxes go when nobody said: in layers, each after the ones that lead to it, with room for the lines between.
// nodes [{id, w, h}], edges [{id, from, to, gap}] → {at: {id: {x, y}}, bends: {edge: [[x, y]…]}, w, h}, top left at 0, 0.

/** One group of boxes that hang together, from left to right. */
function group(nodes, edges) {
  const by = new Map(nodes.map((n) => [n.id, n])), out = new Map(nodes.map((n) => [n.id, []]));
  for (const e of edges) out.get(e.from).push(e);
  // Lines that would close a circle are turned round for the layers only. Asked first where nothing leads to.
  const into = new Set(edges.map((e) => e.to)), state = new Map(), back = new Set();
  const visit = (start) => {
    const stack = [[start, 0]];
    state.set(start, 1);
    while (stack.length) {
      const top = stack.at(-1), e = out.get(top[0])[top[1]++];
      if (!e) { state.set(top[0], 2); stack.pop(); }
      else if (state.get(e.to) === 1) back.add(e);
      else if (!state.has(e.to)) { state.set(e.to, 1); stack.push([e.to, 0]); }
    }
  };
  for (const n of [...nodes.filter((n) => !into.has(n.id)), ...nodes]) if (!state.has(n.id)) visit(n.id);
  const ways = edges.map((e) => (back.has(e) ? { e, a: e.to, b: e.from } : { e, a: e.from, b: e.to }));
  const layer = new Map(nodes.map((n) => [n.id, 0]));
  for (let i = 0, moved = true; moved && i <= nodes.length; i++) { moved = false; for (const { a, b } of ways) if (layer.get(b) <= layer.get(a)) { layer.set(b, layer.get(a) + 1); moved = true; } }
  // A box nothing leads to stands just before what it leads to.
  for (const n of nodes) { const next = ways.filter((w) => w.a === n.id); if (next.length && !ways.some((w) => w.b === n.id)) layer.set(n.id, Math.min(...next.map((w) => layer.get(w.b))) - 1); }
  const least = Math.min(...layer.values()), layers = [];
  for (const n of nodes) (layers[layer.get(n.id) - least] ??= []).push({ id: n.id, w: n.w, h: n.h, up: [], down: [] });
  for (let i = 0; i < layers.length; i++) layers[i] ??= [];
  const cell = new Map(layers.flat().map((c) => [c.id, c])), bends = new Map();
  const join = (a, b) => { a.down.push(b); b.up.push(a); };
  for (const { e, a, b } of ways) {
    // A line past other layers gets a place of its own in each, so it goes round their boxes.
    let from = cell.get(a);
    const way = [];
    for (let l = layer.get(a) - least + 1; l < layer.get(b) - least; l++) { const c = { id: null, w: 0, h: 26, up: [], down: [] }; layers[l].push(c); way.push(c); join(from, c); from = c; }
    join(from, cell.get(b));
    bends.set(e, back.has(e) ? way.reverse() : way);
  }
  // Fewer crossings: each layer in the order of the middle of its neighbours, some rounds back and forth.
  const mid = (list, at) => (list.length ? list.reduce((s, c) => s + at.get(c), 0) / list.length : null);
  for (let round = 0; round < 8; round++) {
    const down = round % 2 === 0, turns = down ? layers.slice(1) : layers.slice(0, -1).reverse();
    for (const l of turns) {
      const near = layers[layers.indexOf(l) + (down ? -1 : 1)], at = new Map(near.map((c, i) => [c, i])), key = new Map(l.map((c, i) => [c, mid(down ? c.up : c.down, at) ?? i]));
      l.sort((a, b) => key.get(a) - key.get(b));
    }
  }
  // Up and down: stacked, then pulled towards their neighbours without overlapping.
  const GAP = 44;
  for (const l of layers) { let y = 0; for (const c of l) { c.y = y; y += c.h + GAP; } }
  const center = (c) => c.y + c.h / 2;
  for (let round = 0; round < 12; round++) {
    for (const l of round % 2 ? [...layers].reverse() : layers) {
      const want = l.map((c) => { const near = round < 10 ? (round % 2 ? c.down : c.up) : [...c.up, ...c.down]; return near.length ? near.reduce((s, x) => s + center(x), 0) / near.length - c.h / 2 : c.y; });
      // Blocks that push each other move together, by the mean of what they want.
      const blocks = [];
      l.forEach((c, i) => {
        let b = { cells: [c], sum: want[i], h: c.h };
        for (let p = blocks.at(-1); p && p.sum / p.cells.length + p.h + GAP > b.sum / b.cells.length; p = blocks.at(-1)) { blocks.pop(); b = { cells: [...p.cells, ...b.cells], sum: p.sum + b.sum - b.cells.length * (p.h + GAP), h: p.h + GAP + b.h }; }
        blocks.push(b);
      });
      for (const b of blocks) { let y = b.sum / b.cells.length; for (const c of b.cells) { c.y = y; y += c.h + GAP; } }
    }
  }
  let x = 0;
  layers.forEach((l, i) => {
    const w = Math.max(0, ...l.map((c) => c.w));
    for (const c of l) { c.x = x + (w - c.w) / 2; }
    x += w + Math.max(90, ...ways.filter(({ a, b }) => layer.get(a) - least <= i && layer.get(b) - least > i).map(({ e }) => e.gap ?? 0));
  });
  const all = layers.flat(), top = Math.min(...all.map((c) => c.y)), at = {}, lines = {};
  for (const c of all) c.y -= top;
  for (const c of all) if (c.id !== null) at[c.id] = { x: c.x, y: c.y };
  for (const [e, way] of bends) if (way.length) lines[e.id] = way.map((c) => [c.x, center(c)]);
  return { at, bends: lines, w: Math.max(...all.map((c) => c.x + c.w)), h: Math.max(...all.map((c) => c.y + c.h)) };
}

export function layout(nodes, edges, { down = false } = {}) {
  if (!nodes.length) return { at: {}, bends: {}, w: 0, h: 0 };
  const flip = (n) => (down ? { ...n, w: n.h, h: n.w } : n), ids = new Set(nodes.map((n) => n.id)), lines = edges.filter((e) => e.from !== e.to && ids.has(e.from) && ids.has(e.to));
  // Groups that aren't joined are laid out alone, then packed in rows.
  const root = new Map(nodes.map((n) => [n.id, n.id])), find = (id) => { while (root.get(id) !== id) { root.set(id, root.get(root.get(id))); id = root.get(id); } return id; };
  for (const e of lines) root.set(find(e.from), find(e.to));
  const parts = new Map();
  for (const n of nodes) { const r = find(n.id); if (!parts.has(r)) parts.set(r, []); parts.get(r).push(flip(n)); }
  const groups = [...parts.values()].map((list) => { const own = new Set(list.map((n) => n.id)); return group(list, lines.filter((e) => own.has(e.from))); });
  const SPACE = 80, area = groups.reduce((s, g) => s + (g.w + SPACE) * (g.h + SPACE), 0), wide = Math.max(...groups.map((g) => g.w), Math.sqrt(area * (down ? 0.6 : 1.6)));
  const at = {}, bends = {};
  let x = 0, y = 0, tall = 0, W = 0;
  // Joined ones first: single boxes fill up the end.
  for (const g of [...groups].sort((a, b) => (Object.keys(b.at).length > 1) - (Object.keys(a.at).length > 1))) {
    if (x && x + g.w > wide) { x = 0; y += tall + SPACE; tall = 0; }
    const place = (px, py) => (down ? [py + y, px + x] : [px + x, py + y]);
    for (const [id, p] of Object.entries(g.at)) { const [px, py] = place(p.x, p.y); at[id] = { x: px, y: py }; }
    for (const [id, way] of Object.entries(g.bends)) bends[id] = way.map(([px, py]) => place(px, py));
    W = Math.max(W, x + g.w); x += g.w + SPACE; tall = Math.max(tall, g.h);
  }
  return { at, bends, w: down ? y + tall : W, h: down ? W : y + tall };
}
