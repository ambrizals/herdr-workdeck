// What a failed change left behind, and how to say it. Pure: no app imports.
export const UNSURE = "The database gave no answer at the end.";

// No answer came, or it broke off. The change can be there all the same. An error the server sent is an answer.
const SILENT = /timed out|time-?out|closed the connection|connection.{0,20}(was )?(lost|closed|reset)|lost connection|gone away|terminating connection|broken pipe|stopped with code|Could not run docker|need Python/i;
const ANSWERED = /lock timeout|lock wait timeout|statement timeout|canceling statement/i;
export const isUnsure = (text) => text === UNSURE || (SILENT.test(text) && !ANSWERED.test(text));

/**
 * done: scripts that reached their end. total: scripts in the job. text: the error. atomic: false when a script is several steps.
 * → { state: "nothing" | "partly" | "unsure", done, total, title, text: what is true now and then the error }
 */
export function outcomeOf({ done = 0, total = 1, text = "", atomic = true }) {
  const before = done ? ` ${done === 1 ? "Step 1" : `Steps 1 to ${done}`} of ${total} ${done === 1 ? "was" : "were"} saved before it.` : "";
  if (isUnsure(text)) {
    return { state: "unsure", done, total, title: "Not sure it was saved", text: `${text === UNSURE ? UNSURE : text.replace(/\.?\s*$/, ".")}${before} Load again to see what is in the database now.` };
  }
  if (done) return { state: "partly", done, total, title: `Saved ${done} of ${total} steps, then it stopped`, text: `${done === 1 ? "Step 1 is" : `Steps 1 to ${done} are`} in the database. Step ${done + 1}${done + 1 < total ? " and what follows are" : " is"} not. ${text}` };
  if (!atomic) return { state: "partly", done, total, title: "It stopped on the way", text: `Steps before the error can be in the database. Load again to see. ${text}` };
  return { state: "nothing", done, total, title: "Nothing was changed", text };
}

/** One line for a bar in a view. */
export const outcomeLine = (o) => `${o.title}. ${o.text}`;

/** The scripts to run on a new try: never one that is saved, and none at all while it is not sure. */
export const toRun = (scripts, outcome) => (!outcome ? scripts : outcome.state === "unsure" ? [] : scripts.slice(outcome.done));

/** What the review says about failing. */
export const reviewNote = (scripts, atomic) => (scripts > 1 || atomic === false
  ? "The steps run one after another. If one fails, the ones before it stay."
  : "All of it runs together. If one step fails, nothing changes.");
