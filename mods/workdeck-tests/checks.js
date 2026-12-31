// A check is one line of text in the file ("status equals 201"). The screen shows it as what / comparison / value when it
// has that form, else as one text. The text is only rebuilt when a part is edited, so an unedited check never changes.

export const OPS = ["equals", "does not equal", "contains", "below", "above", "matches", "is a number", "is not empty", "exists"];
export const BARE = ["is a number", "is not empty", "exists"]; // comparisons that take no value

const WHAT = "(response time|\\S+)";
const WITH = new RegExp(`^${WHAT} (${OPS.filter((o) => !BARE.includes(o)).join("|")}) (\\S.*)$`);
const WITHOUT = new RegExp(`^${WHAT} (${BARE.join("|")})$`);

export const buildCheck = ({ what, op, value }) => [what, op, BARE.includes(op) ? "" : value].filter((x) => x !== "").join(" ");

/** { form: true, what, op, value, text } when the text fits the form and builds back exactly, else { form: false, text }. */
export function parseCheck(text) {
  const a = WITH.exec(text), b = a ? null : WITHOUT.exec(text);
  if (a || b) {
    const c = { form: true, what: (a ?? b)[1], op: (a ?? b)[2], value: a ? a[3] : "", text };
    if (buildCheck(c) === text) return c;
  }
  return { form: false, text };
}

/** A new, empty check: a form for an api case, a plain sentence for a ui case. */
export const newCheck = (type) => (type === "ui" ? { form: false, text: "", added: true } : { form: true, what: "", op: "equals", value: "", text: "", added: true });

/** The check with one part changed; its text is built again. */
export function editCheck(c, part, v) {
  if (!c.form) return { ...c, text: v };
  const next = { ...c, [part]: v };
  next.text = next.what === "" && next.value === "" ? "" : buildCheck(next);
  return next;
}

/** A form check with only one of its two sides filled in: it would be written half, so a save says so. */
export const halfCheck = (c) => c.form && c.text !== "" && (c.what === "" || (!BARE.includes(c.op) && c.value === "")) && c.text !== c.original;
