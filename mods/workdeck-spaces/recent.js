// Folders of workspaces, kept so a closed one can be opened again.
const KEEP = 30, SHOW = 6;
const clean = (f) => (f && f.length > 1 ? f.replace(/\/+$/, "") : f);
// Temporary folders aren't worth coming back to.
const temporary = (f) => /^(\/private)?\/tmp\//.test(f ?? "");
export const tilde = (f, home) => (home && (f === home || f.startsWith(`${home}/`)) ? `~${f.slice(home.length)}` : f);
export const loudest = (statuses) => ["blocked", "done", "working"].find((s) => statuses.includes(s)) ?? null;

// saved: { [space id]: { folder, name, at } }. Returns the same object when nothing has changed.
export function remember(saved, open, home, now) {
  let next = saved;
  if (Object.values(saved).some((r) => temporary(r?.folder))) next = Object.fromEntries(Object.entries(saved).filter(([, r]) => !temporary(r?.folder)));
  for (const s of open) {
    const folder = clean(s.folder);
    if (!folder || folder === clean(home) || folder === "/" || temporary(folder)) continue;
    const name = s.name || folder.split("/").pop(), old = saved[s.id];
    if (old?.folder === folder && old.name === name && now - old.at < 3600e3) continue;
    if (next === saved) next = { ...saved };
    next[s.id] = { folder, name, at: now };
  }
  if (next === saved) return saved;
  return Object.fromEntries(Object.entries(next).sort((a, b) => b[1].at - a[1].at).slice(0, KEEP));
}
export function recentOf(saved, openFolders) {
  const seen = new Set(openFolders.map(clean));
  return Object.values(saved).filter((r) => r?.folder).sort((a, b) => b.at - a.at)
    .filter((r) => !seen.has(r.folder) && seen.add(r.folder)).slice(0, SHOW);
}
