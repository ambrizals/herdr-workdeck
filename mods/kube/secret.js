// Reading one value of a secret, when asked for. No app imports, so `node --test` runs it.
export const SHOWN = 60000; // ms a value stays on screen
const CUT = 4000;

// kubectl's arguments for one key's value, in base64. Only that value leaves kubectl.
export function args(o, key) {
  if (!/^[-._a-zA-Z0-9]+$/.test(key)) throw new Error("Not a valid key name.");
  return ["get", "secret", o.metadata.name, "-n", o.metadata.namespace, "-o", `go-template={{index .data "${key}"}}`];
}

const ABC = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
export function bytes(text) {
  const s = String(text).replace(/\s+/g, "");
  if (s.length % 4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(s)) throw new Error("The secret has no such key any more.");
  const out = [];
  let n = 0, bits = 0;
  for (const c of s.replace(/=+$/, "")) {
    n = ((n << 6) | ABC.indexOf(c)) & 0xffffff; bits += 6;
    if (bits >= 8) { bits -= 8; out.push((n >> bits) & 255); }
  }
  return out;
}

// The text in UTF-8, or null when the bytes aren't text.
export function text(list) {
  let out = "";
  for (let i = 0; i < list.length;) {
    const b = list[i++], more = b < 0x80 ? 0 : b >= 0xc2 && b < 0xe0 ? 1 : b >= 0xe0 && b < 0xf0 ? 2 : b >= 0xf0 && b < 0xf5 ? 3 : -1;
    if (more < 0 || (b < 32 && b !== 9 && b !== 10 && b !== 13) || b === 127) return null;
    let c = more ? b & (0x3f >> more) : b;
    for (let k = 0; k < more; k++) { const x = list[i++]; if (x === undefined || (x & 0xc0) !== 0x80) return null; c = (c << 6) | (x & 0x3f); }
    if (c > 0x10ffff || (c >= 0xd800 && c < 0xe000) || (more === 2 && c < 0x800) || (more === 3 && c < 0x10000)) return null;
    out += String.fromCodePoint(c);
  }
  return out;
}

// What the panel shows for a value: { text, note }.
export function shown(base64) {
  const list = bytes(base64), s = text(list);
  if (!list.length) return { text: "", note: "Empty" };
  if (s === null) return { text: "", note: `Not text (${list.length} bytes). Copy gives the decoded bytes.` };
  return s.length > CUT ? { text: s.slice(0, CUT), note: `The first ${CUT} of ${s.length} characters. Copy gives all of it.` } : { text: s, note: "" };
}
export const size = (masked) => /(\d+) bytes/.exec(masked ?? "")?.[1] ?? null;
