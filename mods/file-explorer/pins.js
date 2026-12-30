// Added for this setup: files and folders pinned to the top of Files. Shared "file-explorer.pins" is a list of
// { path, dir, on, project }: absolute paths, in the order shown. `project` is the repository, or the folder shown when
// there is none, so the pins of one project don't show in a folder that holds many.
import { under, within } from "./ops.js";

export const PINS = "file-explorer.pins";
export const pinsOf = (value) => (Array.isArray(value) ? value.filter((p) => p && typeof p.path === "string") : []);
const same = (p, path, on) => p.path === path && (p.on ?? null) === (on ?? null);
const trim = (root) => root.replace(/\/+$/, "");

/** The pins of the folder shown: { path (under root), dir }. */
export function shownIn(value, root, on) {
  if (!root) return [];
  const top = trim(root);
  return pinsOf(value).filter((p) => (p.on ?? null) === (on ?? null) && p.path.startsWith(`${top}/`) && within(top, trim(p.project ?? top)))
    .map((p) => ({ path: p.path.slice(top.length + 1), dir: Boolean(p.dir) }));
}
/** The list with this one pinned last, or without it when it was pinned. */
export function toggled(value, { root, on, path, dir, project }) {
  const list = pinsOf(value), abs = under(root, path);
  if (list.some((p) => same(p, abs, on))) return list.filter((p) => !same(p, abs, on));
  return [...list, { path: abs, dir: Boolean(dir), on: on ?? null, project: project ?? root }];
}
/** After a rename or a move: the pin of it, and of what is in it, goes along. */
export function followed(value, on, from, to) {
  return pinsOf(value).map((p) => ((p.on ?? null) === (on ?? null) && within(p.path, from) ? { ...p, path: to + p.path.slice(from.length) } : p));
}
/** One dragged onto another takes its place. The others keep their order. */
export function reordered(value, on, path, target) {
  const list = pinsOf(value), a = list.findIndex((p) => same(p, path, on)), b = list.findIndex((p) => same(p, target, on));
  if (a < 0 || b < 0 || a === b) return list;
  const out = list.slice(), [one] = out.splice(a, 1);
  out.splice(b, 0, one);
  return out;
}
