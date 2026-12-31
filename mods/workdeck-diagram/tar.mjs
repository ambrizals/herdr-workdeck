// Reads a tar as it comes in, so that a large archive never has to be in memory.
/** Calls `file(name, bytes)` for each file `want(name)` says yes to. Give it to a stream as an async generator's source. */
export async function untar(source, want, file) {
  let left = Buffer.alloc(0), at = null, long = null;
  const field = (b, from, n) => b.toString("utf8", from, from + n).replace(/\0.*$/s, "");
  for await (const chunk of source) {
    left = left.length ? Buffer.concat([left, chunk]) : chunk;
    for (;;) {
      if (!at) {
        if (left.length < 512) break;
        const head = left.subarray(0, 512); left = left.subarray(512);
        if (!head[0]) continue; // the empty blocks at the end
        const size = parseInt(field(head, 124, 12).trim() || "0", 8), type = field(head, 156, 1), prefix = field(head, 345, 155);
        if (!Number.isFinite(size) || size < 0 || size > 200e6) throw new Error("The archive couldn't be read");
        const name = long ?? (prefix ? `${prefix}/` : "") + field(head, 0, 100), plain = type === "0" || type === "";
        if (type !== "x") long = null;
        at = { name, size, skip: Math.ceil(size / 512) * 512 - size, keep: type === "x" || (plain && want(name)), pax: type === "x", parts: [], got: 0 };
      }
      const n = Math.min(at.size - at.got, left.length);
      if (n) { if (at.keep) at.parts.push(Buffer.from(left.subarray(0, n))); at.got += n; left = left.subarray(n); }
      if (at.got < at.size) break;
      const pad = Math.min(at.skip, left.length); left = left.subarray(pad); at.skip -= pad;
      if (at.skip) break;
      const done = at; at = null;
      if (done.pax) long = /(?:^|\n)\d+ path=([^\n]*)\n/.exec(Buffer.concat(done.parts).toString("utf8"))?.[1] ?? null;
      else if (done.keep) await file(done.name, Buffer.concat(done.parts));
    }
  }
  if (at) throw new Error("The archive is cut off");
}
