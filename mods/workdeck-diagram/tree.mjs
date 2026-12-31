// A diagram's file as a tree that can be changed and written back: every attribute stays, in its order. Only what
// draw.io writes is understood: elements, attributes and text. No file system in here.
import { inflateRawSync } from "node:zlib";
import { escape, normal } from "./xml.mjs";

const NAMED = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };
const plain = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (all, e) => { if (e[0] !== "#") return NAMED[e] ?? all; const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1)); return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : ""; });
export const node = (name, attrs = {}, kids = []) => ({ name, attrs, kids });
export const tidy = (n) => String(Math.round(n * 100) / 100 || 0);

export function parse(text) {
  const top = node("", {}), stack = [top], re = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<\/([\w:.-]+)\s*>|<([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/y;
  while (re.lastIndex < text.length) {
    const at = re.lastIndex, m = re.exec(text), into = stack.at(-1);
    if (!m) throw new Error(`This file isn't a draw.io diagram (at letter ${at})`);
    if (m[1] !== undefined) into.kids.push(m[1]);
    else if (m[2]) { if (stack.length < 2 || into.name !== m[2]) throw new Error(`This file is damaged: </${m[2]}> closes nothing`); stack.pop(); }
    else if (m[3]) {
      const n = node(m[3]);
      for (const a of m[4].matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) n.attrs[a[1]] = plain(a[2] ?? a[3]);
      into.kids.push(n);
      if (!m[5]) stack.push(n);
    } else if (m[6]?.trim()) into.kids.push(plain(m[6].trim()));
  }
  if (stack.length > 1) throw new Error("This file is cut off");
  return top.kids.find((k) => k.name) ?? node("");
}
export function write(n, pad = "") {
  if (typeof n === "string") return pad + escape(n);
  const open = `${pad}<${n.name}${Object.entries(n.attrs).map(([k, v]) => ` ${k}="${escape(v)}"`).join("")}`;
  return n.kids.length ? `${open}>\n${n.kids.map((k) => write(k, `${pad}  `)).join("\n")}\n${pad}</${n.name}>` : `${open} />`;
}
export const child = (n, name) => n?.kids.find((k) => k.name === name);

/** The file and one of its pages: {file, name, names, root}. A page kept packed is unpacked. */
export function page(text, which) {
  let file = parse(normal(text));
  if (file.name === "mxGraphModel") file = node("mxfile", {}, [node("diagram", { id: "page-1", name: "Page-1" }, [file])]);
  const pages = file.kids.filter((k) => k.name === "diagram"), names = pages.map((p, i) => p.attrs.name ?? `Page-${i + 1}`);
  const at = which === undefined || which === null || which === "" ? 0 : names.includes(String(which)) ? names.indexOf(String(which)) : Number(which) - 1, p = pages[at];
  if (!p) throw new Error(`There is no page "${which}". Pages: ${names.join(", ")}`);
  if (typeof p.kids[0] === "string") {
    try { p.kids = [parse(decodeURIComponent(inflateRawSync(Buffer.from(p.kids[0], "base64"), { maxOutputLength: 50e6 }).toString("latin1")))]; } catch { throw new Error("This page is packed in a way that can't be read"); }
  }
  const root = child(child(p, "mxGraphModel"), "root");
  if (!root) throw new Error("This page has nothing a diagram needs");
  return { file, name: names[at], names, root };
}
