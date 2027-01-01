// The logic of the Sign-ins view with nothing drawn: a sign-in as the form edits it and as the file has it, what is
// wrong with the form, the lines that go in Git, and which cases can be added to a sign-in. Tested in signin-model.test.mjs.

export const NAME = /^[A-Za-z_][A-Za-z0-9_-]{0,39}$/;
export const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"];
export const KINDS = [["request", "Request"], ["header", "Header"], ["case", "Test case"]];
const WORD = /^[A-Za-z_][A-Za-z0-9_]*$/, HEADER = /^[A-Za-z][A-Za-z0-9-]*$/, BODY_KEY = /^[A-Za-z_][A-Za-z0-9_.-]*$/;
const SECRET = /\$[A-Z_][A-Z0-9_]*/;

export const cap = (s) => String(s).charAt(0).toUpperCase() + String(s).slice(1);
const isMap = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const flat = (v) => isMap(v) && Object.values(v).every((x) => x === null || typeof x !== "object");
const rows = (map) => (isMap(map) ? Object.entries(map).map(([k, v]) => [k, v === null ? "" : String(v)]) : []);
const filled = (list) => list.filter(([k, v]) => k.trim() !== "" || v.trim() !== "");

/** How a sign-in signs in: with a request, with headers it already has, or with the login page alone. */
export const kindOf = (s) => (s?.request !== undefined ? "request" : s?.send !== undefined ? "header" : "case");
export const kindWord = (s) => KINDS.find(([k]) => k === kindOf(s))[1];
export const hasSecret = (text) => SECRET.test(String(text));

/** A sign-in of the file as the form holds it. A body that is more than names and plain values is kept as it is. */
export function fromFile(name, s = {}) {
  const [method, path] = String(s.request ?? "POST /auth/login").split(" ");
  const kept = s.body !== undefined && !flat(s.body);
  return {
    name, kind: kindOf(s), method: METHODS.includes(method) ? method : "POST", path: path ?? "",
    body: kept ? [] : rows(s.body), bodyKept: kept ? s.body : null, bodyWas: flat(s.body) ? s.body : {},
    take: rows(s.take), send: rows(s.send), ui_case: String(s.ui_case ?? ""),
  };
}

/** A new sign-in: a request, as most logins are. */
export const blank = (name) => fromFile(name, { request: "POST /auth/login", body: { email: "", password: "" }, take: { token: "body.token" }, send: { Authorization: "Bearer {token}" } });

const mapOf = (list) => Object.fromEntries(filled(list).map(([k, v]) => [k.trim(), v.trim()]));

/** The form back as a sign-in of the file. Only what its kind uses is written. */
export function toFile(d) {
  const ui = d.ui_case ? { ui_case: d.ui_case } : {};
  if (d.kind === "case") return { ...ui };
  const send = mapOf(d.send);
  if (d.kind === "header") return { ...(Object.keys(send).length ? { send } : {}), ...ui };
  // A body value keeps its kind (a number stays a number) while its text is what the file had.
  const body = d.bodyKept ?? Object.fromEntries(filled(d.body).map(([k, v]) => {
    const key = k.trim(), was = d.bodyWas?.[key];
    return [key, was !== undefined && was !== null && String(was) === v.trim() ? was : v.trim()];
  }));
  const take = mapOf(d.take);
  return {
    request: `${d.method} ${d.path.trim()}`, ...(Object.keys(body).length ? { body } : {}),
    ...(Object.keys(take).length ? { take } : {}), ...(Object.keys(send).length ? { send } : {}), ...ui,
  };
}

const twice = (list) => { const keys = filled(list).map(([k]) => k.trim()); return keys.find((k, i) => keys.indexOf(k) !== i) ?? null; };

/**
 * What is wrong with the form, in words. `others`: the names of the other sign-ins; `cases`: the project's cases
 * ({ id, type }).
 */
export function draftProblems(d, others = [], cases = []) {
  const out = [], name = d.name.trim();
  if (!NAME.test(name)) out.push("Name: letters, digits, - and _ only, starting with a letter, at most 40 characters.");
  else if (others.includes(name)) out.push(`Another sign-in is already called ${name}.`);
  const sends = filled(d.send), takes = filled(d.take);
  if (d.kind === "request") {
    if (!/^\/\S*$/.test(d.path.trim())) out.push("Request: the path starts with / and has no spaces, such as /auth/login.");
    for (const [k] of filled(d.body)) if (!BODY_KEY.test(k.trim())) out.push(`Body: "${k.trim()}" is not a plain name.`);
    for (const [k, v] of filled(d.body)) if (v.trim() === "") out.push(`Body: ${k.trim() || "a line"} has no value.`);
    if (twice(d.body)) out.push(`Body: ${twice(d.body)} is there twice.`);
    for (const [k, v] of takes) {
      if (!WORD.test(k.trim())) out.push(`Take: "${k.trim()}" must be a plain word, such as token.`);
      if (!/^(body|header|cookie)\.\S+$/.test(v.trim())) out.push(`Take ${k.trim() || "this"}: where it is in the answer, starting with body., header. or cookie., such as body.token.`);
    }
    if (twice(d.take)) out.push(`Take: ${twice(d.take)} is there twice.`);
  }
  if (d.kind !== "case") {
    for (const [k, v] of sends) {
      if (!HEADER.test(k.trim())) out.push(`Send: "${k.trim()}" is not the name of a header.`);
      if (v.trim() === "") out.push(`Send: ${k.trim() || "a line"} has no value.`);
      for (const ref of v.matchAll(/\{([A-Za-z_][A-Za-z0-9_]*)\}/g)) {
        if (d.kind === "header") out.push(`Send ${k.trim()}: {${ref[1]}} comes from a request's answer, and this sign-in makes no request.`);
        else if (!takes.some(([t]) => t.trim() === ref[1])) out.push(`Send ${k.trim()}: {${ref[1]}} is not taken from the answer above.`);
      }
    }
    if (twice(d.send)) out.push(`Send: ${twice(d.send)} is there twice.`);
    if (d.kind === "header" && !sends.length) out.push("Header: add at least one header to send.");
  }
  if (d.kind === "case" && !d.ui_case) out.push("Test case: choose the case that logs in with the page.");
  if (d.ui_case && !cases.some((c) => c.id === d.ui_case && c.type === "ui")) out.push(`${d.ui_case} is not a UI case of this project.`);
  return out;
}

export const sameSign = (a, b) => a.name.trim() === b.name.trim() && JSON.stringify(toFile(a)) === JSON.stringify(toFile(b));

/** The first free name like `base`: "customer", "customer-2", ... */
export function freeName(base, names) {
  for (let i = 1; ; i++) { const n = i === 1 ? base : `${base}-${i}`; if (!names.includes(n)) return n; }
}

/** The lines of a sign-in as they go in Git, to show: [{ text, secret }]. Plain, for reading; the file is written by signins-save.mjs. */
export function fileLines(name, s) {
  const out = [{ text: `${name || "name"}:`, secret: false }];
  const walk = (v, pad) => {
    for (const [k, x] of Object.entries(v)) {
      if (isMap(x)) { out.push({ text: `${pad}${k}:`, secret: false }); walk(x, `${pad}  `); }
      else out.push({ text: `${pad}${k}: ${Array.isArray(x) ? JSON.stringify(x) : x}`, secret: hasSecret(x) });
    }
  };
  walk(s, "  ");
  return out;
}

/** Whether a case can sign in with a sign-in, and why not: { ok, why }. `sign`: the sign-in as a run uses it. */
export function canUse(c, sign) {
  if (sign?.ui_case === c.id) return { ok: false, why: "logs in by itself" };
  if (c.type === "ui" && !sign?.ui_case) return { ok: false, why: "needs a login page case" };
  return { ok: true, why: null };
}

/** The rows of "Add a case": the cases that do not use `name` yet, with who each is now and whether it can use it. */
export function addRows(cases, name, sign, query = "") {
  const q = query.trim().toLowerCase();
  return cases.filter((c) => c.signed_in_as !== name && (!q || `${c.id} ${c.title} ${c.feature ?? ""}`.toLowerCase().includes(q))).map((c) => {
    const can = canUse(c, sign);
    return { id: c.id, title: c.title, type: c.type, other: c.signed_in_as || null, ok: can.ok, why: can.why };
  });
}

/** The cases of a sign-in that its list shows: the first ones, or all: { shown, more }. */
export function casesShown(list, all, limit = 7) {
  return all || list.length <= limit + 1 ? { shown: list, more: 0 } : { shown: list.slice(0, limit), more: list.length - limit };
}

export const casesWord = (n) => `${n} case${n === 1 ? "" : "s"}`;
