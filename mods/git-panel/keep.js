// Added for this setup: what was read of the last few repositories, so that coming back to one shows it at once
// instead of an empty panel. It is read again right away: this is only what shows until then.
const MOST = 8;
const FIELDS = ["root", "on", "common", "state", "status", "heads", "remotes", "tags", "stashes", "remoteNames", "remoteList", "merged", "stats",
  "commits", "rows", "width", "index", "pills", "limit", "more", "paged", "stamp", "sel", "empty", "hub", "hubAt", "hubRoot", "hubRemotes", "remoteKey"];

/** Keeps what the panel shows, under its context. Nothing while it has no repository or shows an error. */
export function keep(kept, panel) {
  if (!panel.context || !panel.root || panel.error) return;
  const one = Object.fromEntries(FIELDS.map((f) => [f, panel[f]]));
  one.details = new Map([...panel.details].filter(([, d]) => !d.loading)); // one still being read is asked for again
  kept.delete(panel.context);
  kept.set(panel.context, one);
  while (kept.size > MOST) kept.delete(kept.keys().next().value);
}
/** Puts it back; whether there was something. */
export function bringBack(kept, panel, context) {
  const one = kept.get(context);
  if (!one) return false;
  Object.assign(panel, one, { details: new Map(one.details) });
  return true;
}
