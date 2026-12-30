# Diff

`git-diff`: shows a change: work not committed, a commit, or a comparison.

## Good to know

- What to show comes in shared `git-diff.open`. The first lines of `main.js` describe its form.

## Files

| File | What it does |
|---|---|
| `main.js` | The diff pane: what the Git panel's selection changed, file by file, beside the terminals |
| `controls.js` | The controls of docs/agents/design.md ("Controls"), one builder for each: its sizes, its colors and its states |
| `diff.js` | What a diff from git says, as rows to draw: one under the other, or side by side, with the words that changed inside a changed line |
| `file-picker.js` | Search the file list belonging to the pane that opened this dialog |
| `git-guard.js` | Safe ways to run Git, the same file as in `git-panel` |
| `history.js` | One file's history: the commits that changed it, newest first, each with the name the file had then |
| `images.js` | A Git object spec names an immutable side once resolved |
| `notes.js` | The editor and the list of saved feedback both belong to the branch comparison that opened them |
| `review.js` | Branch review uses only full ref names and immutable commit IDs |
| `sh.js` | `sh` on every computer: `exec("sh", args, options)` that also works on Windows |
| `syntax.js` | Lightweight syntax colors for the displayed text |
| `wrap.js` | Visual lines, expressed as UTF-16 offsets into the original displayed line |

This mod has no tests here.

## Where it comes from

A copy from herdr-powertools. Changed: opens in a tab, no file list, controls in the top bar. Credits and licence: [NOTICE](../../NOTICE).
