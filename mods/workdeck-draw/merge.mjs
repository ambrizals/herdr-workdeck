// Two people, or a person and an agent, changed the same drawing. Everything only one of them touched is taken from
// that one; what both changed differently is a conflict, and the page asks. No file system and no page here.
import { normal } from "./scene.mjs";

// These only make sense together: half a line from each side would be neither.
const GROUPS = [["points", "startBinding", "endBinding", "fixedSegments", "elbowed", "startIsSpecial", "endIsSpecial"], ["text", "originalText", "fontSize", "fontFamily", "lineHeight", "autoResize"]];
const LINES = new Set(["arrow", "line", "freedraw"]);
const str = (x) => JSON.stringify(x) ?? "";

/** One value from three: {value} or {clash: true}. */
const pick = (b, m, t) => (str(m) === str(t) || str(t) === str(b) ? { value: m } : str(m) === str(b) ? { value: t } : { clash: true, value: m });

// What is attached to a shape is a set: both sides may have added an arrow.
function attached(b, m, t) {
  const ids = (l) => new Map((l ?? []).map((x) => [x.id, x])), B = ids(b), M = ids(m), T = ids(t), out = [];
  for (const [id, x] of [...M, ...[...T].filter(([id]) => !M.has(id))]) if (!(B.has(id) && (!M.has(id) || !T.has(id)))) out.push(x);
  return out.length ? out : null;
}
function element(b, m, t) {
  const line = LINES.has(m.type), groups = [...GROUPS.map((g) => [...g]), ["x", "y"], ["width", "height"]];
  if (line) { groups[0].push("x", "y", "width", "height"); groups.length = 2; }
  // A text's size follows from its words.
  if (m.type === "text") { groups[1].push("width", "height"); groups.pop(); }
  const keys = new Set([...Object.keys(m), ...Object.keys(t)]), out = { ...m };
  let clash = false;
  for (const keysOf of [...groups, ...[...keys].filter((k) => k !== "boundElements" && k !== "seed" && !groups.some((g) => g.includes(k))).map((k) => [k])]) {
    const of = (x) => keysOf.map((k) => x[k] ?? null), r = pick(of(b), of(m), of(t));
    if (r.clash) { clash = true; continue; }
    keysOf.forEach((k, i) => { if (r.value[i] !== null || k in m || k in t) out[k] = r.value[i]; });
  }
  out.boundElements = attached(b.boundElements, m.boundElements, t.boundElements);
  return { value: out, clash };
}

/** The order things lie in: theirs when they changed it, with what only I have after its neighbour. */
function order(b, m, t, there) {
  const kept = (l, other) => l.filter((id) => other.has(id)).join("\n"), B = new Set(b);
  const [lead, rest] = kept(t, B) === kept(b, new Set(t)) ? [m, t] : [t, m], out = lead.filter((id) => there.has(id)), had = new Set(out);
  rest.forEach((id, i) => {
    if (had.has(id) || !there.has(id)) return;
    let at = -1;
    for (let k = i - 1; k >= 0 && at < 0; k--) at = out.indexOf(rest[k]);
    out.splice(at < 0 ? (i ? out.length : 0) : at + 1, 0, id);
    had.add(id);
  });
  return out;
}

/** {scene, conflicts: [ids], took: how many changes of theirs came in}. In a conflict the scene has my side. */
export function merge(base, mine, theirs) {
  const [b, m, t] = [base, mine, theirs].map(normal), by = (s) => new Map(s.elements.map((e) => [e.id, e])), B = by(b), M = by(m), T = by(t);
  const out = new Map(), conflicts = [];
  let took = 0;
  for (const id of new Set([...M.keys(), ...T.keys(), ...B.keys()])) {
    const x = B.get(id), y = M.get(id), z = T.get(id), r = pick(x, y, z);
    if (!r.clash) { if (r.value) out.set(id, r.value); if (str(r.value) !== str(y)) took++; continue; }
    if (x && y && z && y.type === z.type) {
      const e = element(x, y, z);
      out.set(id, e.value);
      if (e.clash) conflicts.push(id); else took++;
      continue;
    }
    conflicts.push(id); // removed by one and changed by the other, or added twice
    if (y) out.set(id, y);
  }
  // Labels and arrows of something that is gone, and things in a frame that is gone.
  for (const [id, e] of out) {
    if (e.containerId && !out.has(e.containerId)) { if (conflicts.length) continue; out.delete(id); }
    else if (e.frameId && !out.has(e.frameId)) out.set(id, { ...e, frameId: null });
  }
  for (const [id, e] of out) {
    const fixed = { ...e };
    if (e.boundElements) { const left = e.boundElements.filter((x) => out.has(x.id)); fixed.boundElements = left.length ? left : null; }
    for (const end of ["startBinding", "endBinding"]) if (e[end] && !out.has(e[end].elementId)) fixed[end] = null;
    out.set(id, fixed);
  }
  const ids = (s) => s.elements.map((e) => e.id), look = Object.fromEntries(Object.keys(m.appState).map((k) => [k, pick(b.appState[k], m.appState[k], t.appState[k]).value]));
  return { scene: normal({ elements: order(ids(b), ids(m), ids(t), out).map((id) => out.get(id)), appState: look, files: { ...t.files, ...m.files } }), conflicts, took };
}
