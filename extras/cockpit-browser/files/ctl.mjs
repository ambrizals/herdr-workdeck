// One request to cockpit's browser: node ctl.mjs '{"op":"tab.navigate",…}'; prints its answer.
import net from "node:net";
import path from "node:path";
const socket = net.createConnection(process.env.COCKPIT_BROWSER_SOCKET || path.join(process.env.HOME, ".cache/cockpit/browser.sock"));
let text = "";
socket.setTimeout(8000, () => { console.log('{"error":"no answer"}'); process.exit(1); });
socket.on("error", (e) => { console.log(JSON.stringify({ error: e.message })); process.exit(1); });
socket.on("connect", () => socket.write(process.argv[2] + "\n"));
socket.on("data", (d) => { text += d; const end = text.indexOf("\n"); if (end >= 0) { console.log(text.slice(0, end)); process.exit(0); } });
