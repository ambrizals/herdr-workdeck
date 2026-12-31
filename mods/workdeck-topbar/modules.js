// The parts someone turned off in Setup check (shared "modules.off"): they are left out here, and say so when asked for.
import { notify, run, shared } from "herdr";

const TABS = { db: ["workdeck-db-explorer", "DB Explorer"], kube: ["kube", "Kubernetes"] };
const NAMES = { db: "DB Explorer", kube: "Kubernetes", figcraft: "FigCraft", draw: "Drawings", diagram: "Diagrams", tests: "Tests" };
export const isOff = (id) => Boolean(id) && (shared("modules.off") ?? []).includes(id);
export const tellOff = (id) => notify({ title: `${NAMES[id] ?? "This part"} is off`, body: "Turn it on in Setup check, under Parts of Workdeck.", level: "info" });
export function openModule(id) {
  const tab = TABS[id];
  if (!tab) return;
  if (isOff(id)) tellOff(id); else run("tab.new", { mod: tab[0], name: tab[1] });
}
