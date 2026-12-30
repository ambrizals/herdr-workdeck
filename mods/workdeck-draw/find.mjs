// The list of drawings: what a search finds, and how long ago each was saved.
/** Files that have every word of the search in their path; names that start with it first, else newest first as given. */
export function found(files, text) {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean), name = (f) => f.file.toLowerCase().split("/").pop();
  if (!words.length) return files;
  const hits = files.filter((f) => words.every((w) => f.file.toLowerCase().replace(/\.excalidraw$/, "").includes(w)));
  return [...hits.filter((f) => name(f).startsWith(words[0])), ...hits.filter((f) => !name(f).startsWith(words[0]))];
}
export function ago(at, now = Date.now()) {
  const m = Math.floor((now - at) / 60_000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  if (m < 1440) return `${Math.floor(m / 60)}h ago`;
  const d = Math.floor(m / 1440);
  return d === 1 ? "yesterday" : d < 7 ? `${d} days ago` : d < 14 ? "last week" : new Date(at).toISOString().slice(0, 10);
}
