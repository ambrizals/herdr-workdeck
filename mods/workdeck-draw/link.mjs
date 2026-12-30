// Joins npm packages for a page without a build tool. A page can only `import`, and several packages (React among
// them) are still written for `require`: those are wrapped in a module of their own, unchanged inside. No file system
// here, so it can be tested.

/** The names a file asks for with require("…"). */
export const requires = (text) => [...new Set([...text.matchAll(/(?:^|[^.\w$])require\(\s*["']([^"']+)["']\s*\)/g)].map((m) => m[1]))];

/** What a wrapped module can be asked for by name: found by running it is not an option here, so by reading it. */
export function names(text) {
  const out = new Set();
  for (const m of text.matchAll(/(?:^|[^.\w$])(?:module\.)?exports\.([A-Za-z_$][\w$]*)\s*=/g)) out.add(m[1]);
  for (const m of text.matchAll(/Object\.defineProperty\(\s*exports\s*,\s*["']([A-Za-z_$][\w$]*)["']/g)) out.add(m[1]);
  for (const w of ["default", "__esModule"]) out.delete(w);
  return [...out].filter((n) => !/^(break|case|catch|class|const|continue|debugger|delete|do|else|enum|export|extends|false|finally|for|function|if|import|in|instanceof|new|null|return|super|switch|this|throw|true|try|typeof|var|void|while|with|yield|let|static|await)$/.test(n)).sort();
}

/** A `require` file as a module. `links` says what each name it asks for is: {name: address}. `also`: names a file it only passes on has. */
export function wrap(text, links = {}, also = []) {
  const deps = requires(text).filter((x) => links[x]), all = [...new Set([...names(text), ...also])];
  return [
    ...deps.map((x, i) => `import * as d${i} from ${JSON.stringify(links[x])};`),
    `const own = { ${deps.map((x, i) => `${JSON.stringify(x)}: d${i}`).join(", ")} };`,
    // What another wrapped file exported, or a real module as it is.
    "const require = (name) => { const m = own[name]; if (!m) throw new Error(`Not here: ${name}`); return m.__cjs ?? m; };",
    `const module = { exports: {} }, process = { env: { NODE_ENV: "production" } };`,
    "(function (module, exports) {", text, "}).call(module.exports, module, module.exports);",
    "const out = module.exports;",
    "export { out as __cjs };",
    // As a page expects of old packages: the default is the whole, unless it says it was a module once.
    "export default out;",
    ...all.map((n, i) => `const e${i} = out[${JSON.stringify(n)}]; export { e${i} as ${n} };`),
    "",
  ].join("\n");
}

// Some modules ask Node whether this is for real; a page has no such thing.
const HERE = 'const process = { env: { NODE_ENV: "production" } };\n';
const MODULE = /(\bfrom|\bimport)(\s*\(?\s*)(["'])([^"'\s]+)\3/g;
// Excalidraw looks for its fonts on a public server when its own aren't there. Here it only looks beside itself.
const FAR = /`https:\/\/esm\.sh\/\$\{.{0,160}?\}\/dist\/prod\/`/g;
/** A page's module with the packages it names replaced by addresses. */
export const relink = (text, links = {}) => (/\bprocess\.env\b/.test(text) ? HERE : "") + text.replace(FAR, 'new URL("./", import.meta.url).href').replace(MODULE, (all, word, gap, q, spec) => (Object.hasOwn(links, spec) ? `${word}${gap}${q}${links[spec]}${q}` : all));
/** `to` as an address from `from`, both paths of the same folder. */
export function address(from, to) {
  const a = from.split("/").slice(0, -1), b = to.split("/");
  while (a.length && a[0] === b[0]) { a.shift(); b.shift(); }
  return `${a.length ? "../".repeat(a.length) : "./"}${b.join("/")}`;
}
/** Every file of a lock ready for a page: `read(file)` gives its text, `put(file, text)` keeps the new one. */
export function linkAll(files, read, put) {
  // A file that only passes another on (module.exports = require("…")) has the names of that one.
  const known = (f, seen = new Set()) => {
    if (seen.has(f) || files[f]?.kind !== "cjs") return [];
    seen.add(f);
    const text = read(f), on = [...text.matchAll(/module\.exports\s*=\s*require\(\s*["']([^"']+)["']\s*\)/g)].map((m) => files[f].links?.[m[1]]).filter(Boolean);
    return [...names(text), ...on.flatMap((x) => known(x, seen))];
  };
  for (const [f, x] of Object.entries(files)) {
    const links = Object.fromEntries(Object.entries(x.links ?? {}).map(([spec, to]) => [spec, address(f, to)]));
    if (x.kind === "esm") put(f, relink(read(f), links));
    else if (x.kind === "cjs") put(f, wrap(read(f), links, known(f)));
    else if (x.kind === "json") put(f, `export default ${read(f)};\n`);
  }
}
