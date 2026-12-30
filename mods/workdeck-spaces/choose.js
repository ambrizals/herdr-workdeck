// Shared "space.last" is {space: "page" | "tab"}: where each space was left.
/** What choosing a space shows: where it was left. Choosing the one that is in front always shows its page. */
export function choose(last, front, id) {
  return id === front ? "page" : last[id] ?? "page";
}
/** Where each space was left: "page" (its own page) or "tab". The same object when nothing changed. */
export function remember(last, page, front, ids) {
  if (!front || (page && page.space !== front)) return last; // on its way to another space
  const now = page ? "page" : "tab", gone = Object.keys(last).some((id) => !ids.includes(id));
  if (last[front] === now && !gone) return last;
  return { ...Object.fromEntries(Object.entries(last).filter(([id]) => ids.includes(id))), [front]: now };
}
