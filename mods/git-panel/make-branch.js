// The row "New branch" of the branch picker: offered for a name that can be one and that no branch has.
// `refs`: the branches in the picker. `sha`: the commit it starts at, none in a repository without commits.
import { nameError } from "./git.js";

export function newBranch(text, refs, sha) {
  const name = text.trim();
  if (!sha || nameError(name) !== null || refs.some((r) => r.name === name)) return null;
  return { make: true, name, ref: "new branch", sha };
}
// What the panel is asked to do. It refuses when another commit or branch was checked out meanwhile.
export const makeRequest = (row, { root, on, branch }) => ({ root, on, op: "branch", name: row.name, at: row.sha, go: true, expect: { branch, refs: [["HEAD", row.sha]] } });
