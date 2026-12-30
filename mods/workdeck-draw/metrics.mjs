// How wide the letters of the editor's fonts are (space to ~, for 1000 px), measured in a page once. The tools for
// agents run without a page and still make boxes that fit their words; the editor measures again when it opens a file.
const HAND = [400,314,371,783,721,928,718,218,441,402,525,550,257,411,274,561,664,427,700,608,585,618,640,558,636,629,264,298,550,550,550,466,829,676,761,629,780,707,661,780,573,545,569,613,543,766,632,767,698,768,736,622,857,730,592,786,628,564,832,472,589,497,510,670,600,576,555,504,605,537,497,555,567,244,328,533,225,663,526,600,537,539,412,543,553,548,525,693,591,530,572,504,299,544,669];
export const FONT = { hand: 5, code: 8 };
export const LINE = 1.25;
const wide = (c) => c >= 0x1100 && (c <= 0x115f || (c >= 0x2e80 && c <= 0xa4cf) || (c >= 0xac00 && c <= 0xd7a3) || (c >= 0xf900 && c <= 0xfaff) || (c >= 0xff00 && c <= 0xff60) || c >= 0x1f300);
export function width(line, size, font = FONT.hand) {
  let n = 0;
  for (const ch of line) { const c = ch.codePointAt(0); n += font === FONT.code ? 550 : HAND[c - 32] ?? (wide(c) ? 1000 : 600); }
  return (n * size) / 1000;
}
/** `text` broken into lines of at most `max` px, words whole unless one alone is longer. */
export function fold(text, size, max, font = FONT.hand) {
  return text.split("\n").flatMap((par) => {
    const lines = [];
    let line = null; // spaces at the start stay
    for (let word of par.split(" ")) {
      const next = line === null ? word : `${line} ${word}`;
      if (width(next, size, font) <= max) { line = next; continue; }
      if (line !== null) lines.push(line);
      while (width(word, size, font) > max && word.length > 1) { let n = word.length; while (n > 1 && width(word.slice(0, n), size, font) > max) n--; lines.push(word.slice(0, n)); word = word.slice(n); }
      line = word;
    }
    return [...lines, line ?? ""];
  });
}
