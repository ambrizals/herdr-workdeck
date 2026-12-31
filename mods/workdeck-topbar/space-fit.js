// What fits in the top bar of a space's page: the folder gives way first, then the quieter buttons become icons. The
// name and the main button (Open, or Show window) stay. Widths are estimates of the words as drawn.
const word = (s, px) => Math.ceil([...s].length * px);
const button = (label) => word(label, 7) + 22;
const FOLDER_LEAST = 64;

/** width: the bar's, pad: its left side (room for the window's buttons). → { icons, folder, name: the most it may take } */
export function spaceFit({ width, pad, name, quiet, main, extra = 0 }) {
  const fixed = Math.max(14, pad) + 14 + 26 + 10 + extra; // sides, the tile and the gap after it
  const words = quiet.reduce((sum, x) => sum + button(x) + 8, button(main)), small = quiet.length * (28 + 8) + button(main);
  const own = word(name, 8.4) + 4;
  const icons = fixed + own + words + 12 > width;
  const left = width - fixed - (icons ? small : words) - 12;
  return { icons, folder: left - own - 10 >= FOLDER_LEAST, name: Math.max(60, left) };
}
