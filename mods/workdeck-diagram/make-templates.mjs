// Writes templates/*.drawio and templates/index.json. The pictures beside them are made by draw.io itself (make-previews.mjs).
//   node make-templates.mjs
import fs from "node:fs";
import path from "node:path";
import { HERE } from "./paths.mjs";
import { escape, normal } from "./xml.mjs";

const C = { blue: "fillColor=#dae8fc;strokeColor=#6c8ebf;", green: "fillColor=#d5e8d4;strokeColor=#82b366;", yellow: "fillColor=#fff2cc;strokeColor=#d6b656;", red: "fillColor=#f8cecc;strokeColor=#b85450;", grey: "fillColor=#f5f5f5;strokeColor=#999999;", none: "fillColor=none;strokeColor=#999999;" };
const BOX = "rounded=1;arcSize=8;whiteSpace=wrap;html=1;", LINE = "edgeStyle=orthogonalEdgeStyle;rounded=0;html=1;endArrow=block;endFill=1;", STRAIGHT = "html=1;endArrow=block;endFill=1;";
class Sheet {
  constructor() { this.cells = []; this.n = 0; }
  box(id, text, x, y, w, h, style = BOX + C.blue, parent = "1") { this.cells.push(`<mxCell id="${id}" value="${escape(text)}" style="${escape(style)}" vertex="1" parent="${parent}">\n          <mxGeometry x="${x}" y="${y}" width="${w}" height="${h}" as="geometry" />\n        </mxCell>`); return id; }
  /** A line between two shapes; `at` bends it, and a null end is a point {x, y} instead. */
  line(from, to, text = "", { style = LINE, more = "", at = [], label = null } = {}) {
    const end = (v, name) => (typeof v === "string" ? ` ${name}="${v}"` : ""), point = (v, as) => (typeof v === "string" ? "" : `\n            <mxPoint x="${v.x}" y="${v.y}" as="${as}" />`);
    this.cells.push(`<mxCell id="line-${++this.n}" value="${escape(text)}" style="${escape(style + more)}" edge="1" parent="1"${end(from, "source")}${end(to, "target")}>\n          <mxGeometry${label ? ` x="${label[0]}" y="${label[1]}"` : ""} relative="1" as="geometry">${point(from, "sourcePoint")}${point(to, "targetPoint")}${at.length ? `\n            <Array as="points">${at.map(([x, y]) => `\n              <mxPoint x="${x}" y="${y}" />`).join("")}\n            </Array>` : ""}\n          </mxGeometry>\n        </mxCell>`);
  }
  text(name) { return normal(`<mxfile>\n  <diagram id="page-1" name="${escape(name)}">\n    <mxGraphModel grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="1169" pageHeight="827" math="0" shadow="0">\n      <root>\n        <mxCell id="0" />\n        <mxCell id="1" parent="0" />\n        ${this.cells.join("\n        ")}\n      </root>\n    </mxGraphModel>\n  </diagram>\n</mxfile>`); }
}
const two = (a, b) => `<b>${a}</b><br><font style="font-size: 11px">${b}</font>`;
const CYL = "shape=cylinder3;whiteSpace=wrap;html=1;boundedLbl=1;backgroundOutline=1;size=12;";
/** A box with a title and rows, as classes and tables have. `parts`: groups of rows with a line between them. */
function card(s, id, title, x, y, w, parts, color, extra = "") {
  const rows = parts.reduce((n, p) => n + p.length * 24, 0) + (parts.length - 1) * 8;
  s.box(id, title, x, y, w, 28 + rows, `swimlane;fontStyle=1;align=center;verticalAlign=top;childLayout=stackLayout;horizontal=1;startSize=28;horizontalStack=0;resizeParent=1;resizeParentMax=0;resizeLast=0;collapsible=0;marginBottom=0;whiteSpace=wrap;html=1;${extra}${C[color]}`);
  let top = 28;
  parts.forEach((part, i) => {
    if (i) { s.box(`${id}-line-${i}`, "", 0, top, w, 8, `line;strokeWidth=1;fillColor=none;align=left;verticalAlign=middle;spacingTop=-1;spacingLeft=3;spacingRight=3;rotatable=0;labelPosition=right;points=[];portConstraint=eastwest;${/strokeColor=[^;]*;/.exec(C[color])[0]}`, id); top += 8; }
    for (const [n, row] of part.entries()) { s.box(`${id}-${i}-${n}`, row, 0, top, w, 24, "text;strokeColor=none;fillColor=none;align=left;verticalAlign=top;spacingLeft=6;spacingRight=4;overflow=hidden;rotatable=0;points=[[0,0.5],[1,0.5]];portConstraint=eastwest;whiteSpace=wrap;html=1;", id); top += 24; }
  });
}
const side = (from, to) => `exitX=${from[0]};exitY=${from[1]};exitDx=0;exitDy=0;entryX=${to[0]};entryY=${to[1]};entryDx=0;entryDy=0;`;
const L = [0, 0.5], R = [1, 0.5], T = [0.5, 0], B = [0.5, 1];

const all = [
  ["general", "architecture", "Architecture", "architecture", (s) => {
    s.box("cluster", "Cluster: production", 240, 40, 480, 440, `swimlane;startSize=30;html=1;collapsible=0;rounded=1;arcSize=3;fontStyle=1;${C.grey}swimlaneFillColor=none;`);
    s.box("web", two("Web shop", "React"), 40, 110, 130, 60); s.box("gateway", two("Gateway", "nginx"), 280, 110, 140, 60, BOX + C.grey); s.box("api", two("API", "Node, 3 copies"), 540, 110, 140, 60, BOX + C.green);
    s.box("queue", two("Queue", "Redis"), 280, 250, 140, 60, BOX + C.yellow); s.box("worker", two("Worker", "Node"), 540, 250, 140, 60, BOX + C.green); s.box("db", two("Database", "Postgres"), 545, 380, 130, 80, CYL + C.blue); s.box("other", two("Mail service", "outside"), 40, 250, 130, 60, BOX + C.red);
    s.line("web", "gateway", "https", { more: side(R, L) }); s.line("gateway", "api", "", { more: side(R, L) }); s.line("api", "queue", "new event", { more: side(B, T) }); s.line("queue", "worker", "", { more: side(R, L) }); s.line("worker", "db", "", { more: side(B, T) }); s.line("api", "db", "", { more: side(R, R), at: [[700, 140], [700, 420]] });
    s.line("worker", "other", "sends mail", { more: side([0, 0.8], B), at: [[510, 298], [510, 350], [105, 350]] });
  }],
  ["general", "flowchart", "Flowchart", "flowchart", (s) => {
    s.box("start", "Start", 80, 180, 110, 50, `ellipse;whiteSpace=wrap;html=1;${C.green}`); s.box("form", "Fill in the form", 250, 180, 130, 50); s.box("ok", "Is it complete?", 440, 155, 140, 100, `rhombus;whiteSpace=wrap;html=1;${C.yellow}`); s.box("save", "Save it", 650, 180, 120, 50); s.box("end", "Done", 830, 180, 100, 50, `ellipse;whiteSpace=wrap;html=1;${C.green}`); s.box("say", "Say what is missing", 440, 330, 140, 50, BOX + C.red);
    s.line("start", "form"); s.line("form", "ok"); s.line("ok", "save", "yes", { more: side(R, L) }); s.line("save", "end"); s.line("ok", "say", "no", { more: side(B, T) }); s.line("say", "form", "", { more: side(L, B) });
  }],
  ["general", "database-tables", "Database tables", "database-tables", (s) => {
    card(s, "customers", "customers", 60, 60, 190, [["<b>id</b> &nbsp;integer"], ["name &nbsp;text", "email &nbsp;text"]], "blue"); card(s, "orders", "orders", 380, 60, 200, [["<b>id</b> &nbsp;integer"], ["customer_id &nbsp;integer", "status &nbsp;text", "created_at &nbsp;timestamp"]], "blue");
    card(s, "items", "order_items", 700, 60, 200, [["<b>id</b> &nbsp;integer"], ["order_id &nbsp;integer", "product_id &nbsp;integer", "quantity &nbsp;integer"]], "blue"); card(s, "products", "products", 700, 290, 200, [["<b>id</b> &nbsp;integer"], ["name &nbsp;text", "price_cents &nbsp;integer"]], "green");
    const many = "edgeStyle=entityRelationEdgeStyle;fontSize=12;html=1;endArrow=ERoneToMany;startArrow=ERmandOne;rounded=0;";
    s.line("customers-0-0", "orders-1-0", "", { style: many, more: side(R, L) }); s.line("orders-0-0", "items-1-0", "", { style: many, more: side(R, L) }); s.line("products-0-0", "items-1-1", "", { style: many, more: side(R, R) });
  }],
  ["general", "swimlanes", "Swimlanes", "swimlanes", (s) => {
    const lane = (id, name, y, c) => s.box(id, name, 40, y, 860, 120, `swimlane;horizontal=0;startSize=36;html=1;collapsible=0;whiteSpace=wrap;fontStyle=1;${C[c]}swimlaneFillColor=none;`);
    lane("customer", "Customer", 40, "blue"); lane("shop", "Shop", 160, "green"); lane("store", "Warehouse", 280, "yellow");
    s.box("order", "Place order", 110, 70, 120, 60); s.box("check", "Check order", 300, 190, 120, 60, BOX + C.green); s.box("pay", "Take payment", 490, 190, 120, 60, BOX + C.green); s.box("pack", "Pack", 490, 310, 120, 60, BOX + C.yellow); s.box("ship", "Ship", 680, 310, 120, 60, BOX + C.yellow); s.box("get", "Receive", 680, 70, 120, 60);
    s.line("order", "check", "", { more: side(R, T) }); s.line("check", "pay"); s.line("pay", "pack"); s.line("pack", "ship"); s.line("ship", "get", "", { more: side(T, B) });
  }],
  ["uml", "class", "Class", "class-diagram", (s) => {
    card(s, "payment", "<i>Payment</i>", 330, 40, 210, [["+ id: string", "+ amount: number"], ["+ pay(): boolean"]], "blue"); card(s, "card", "CardPayment", 120, 280, 200, [["+ last4: string"], ["+ pay(): boolean"]], "green"); card(s, "bank", "BankTransfer", 550, 280, 200, [["+ iban: string"], ["+ pay(): boolean"]], "green"); card(s, "order", "Order", 700, 40, 180, [["+ number: string"], ["+ total(): number"]], "yellow");
    const is = "edgeStyle=orthogonalEdgeStyle;rounded=0;html=1;endArrow=block;endFill=0;endSize=14;";
    s.line("card", "payment", "", { style: is, more: side(T, B) }); s.line("bank", "payment", "", { style: is, more: side(T, B) }); s.line("order", "payment", "1..*", { style: "edgeStyle=orthogonalEdgeStyle;rounded=0;html=1;endArrow=open;startArrow=diamondThin;startFill=1;startSize=14;endSize=10;", more: side([0, 0.643], R) });
  }],
  ["uml", "sequence", "Sequence", "sequence-diagram", (s) => {
    const life = (id, name, x, c) => s.box(id, name, x, 40, 140, 420, `shape=umlLifeline;perimeter=lifelinePerimeter;whiteSpace=wrap;html=1;container=1;dropTarget=0;collapsible=0;recursiveResize=0;outlineConnect=0;portConstraint=eastwest;size=44;${C[c]}`);
    life("page", "Page", 60, "blue"); life("api", "API", 340, "green"); life("db", "Database", 620, "yellow");
    const bar = (id, x, y, h, c) => s.box(id, "", x, y, 12, h, `html=1;perimeter=orthogonalPerimeter;outlineConnect=0;portConstraint=eastwest;${C[c]}`);
    bar("api-busy", 404, 130, 280, "green"); bar("db-busy", 684, 200, 90, "yellow");
    const go = "html=1;verticalAlign=bottom;endArrow=block;endFill=1;", back = "html=1;verticalAlign=bottom;endArrow=open;dashed=1;endSize=8;", msg = (a, b, y, t, style) => s.line({ x: a, y }, { x: b, y }, t, { style });
    msg(130, 404, 150, "POST /orders", go); msg(416, 684, 220, "insert order", go); msg(684, 416, 280, "order id", back); msg(404, 130, 390, "201 Created", back);
    s.line({ x: 416, y: 320 }, { x: 416, y: 350 }, "send mail later", { style: "edgeStyle=orthogonalEdgeStyle;html=1;align=left;spacingLeft=4;endArrow=block;endFill=1;rounded=0;", at: [[460, 320], [460, 350]] });
  }],
  ["uml", "use-case", "Use case", "use-cases", (s) => {
    const who = (id, name, x, y) => s.box(id, name, x, y, 36, 70, "shape=umlActor;verticalLabelPosition=bottom;verticalAlign=top;html=1;outlineConnect=0;"), can = (id, name, x, y, c = "blue") => s.box(id, name, x, y, 170, 60, `ellipse;whiteSpace=wrap;html=1;${C[c]}`);
    s.box("system", "Web shop", 200, 40, 520, 400, `swimlane;startSize=30;html=1;collapsible=0;fontStyle=1;${C.grey}swimlaneFillColor=none;`); who("customer", "Customer", 70, 190); who("staff", "Staff", 810, 190);
    can("find", "Find a product", 250, 100); can("buy", "Buy", 250, 210); can("track", "Follow my order", 250, 330); can("pay", "Pay", 510, 160, "green"); can("stock", "Change stock", 510, 300, "yellow");
    for (const x of ["find", "buy", "track"]) s.line("customer", x, "", { style: "html=1;endArrow=none;" }); s.line("staff", "stock", "", { style: "html=1;endArrow=none;" });
    s.line("buy", "pay", "«include»", { style: "html=1;endArrow=open;endSize=10;dashed=1;" });
  }],
  ["uml", "activity", "Activity", "activity-diagram", (s) => {
    const act = (id, name, x, y, c = "blue") => s.box(id, name, x, y, 130, 50, `rounded=1;arcSize=40;whiteSpace=wrap;html=1;${C[c]}`);
    s.box("start", "", 50, 210, 30, 30, "ellipse;html=1;fillColor=#333333;strokeColor=#333333;"); act("read", "Read request", 130, 200); s.box("known", "Known user?", 310, 175, 130, 100, `rhombus;whiteSpace=wrap;html=1;${C.yellow}`); act("sign", "Ask to sign in", 310, 60, "red"); s.box("split", "", 500, 150, 8, 150, "html=1;fillColor=#333333;strokeColor=none;"); act("page", "Make the page", 560, 150, "green"); act("log", "Write the log", 560, 250, "green"); s.box("join", "", 740, 150, 8, 150, "html=1;fillColor=#333333;strokeColor=none;"); s.box("end", "", 800, 210, 30, 30, "ellipse;html=1;shape=endState;fillColor=#333333;strokeColor=#333333;");
    s.line("start", "read"); s.line("read", "known"); s.line("known", "sign", "no", { more: side(T, B) }); s.line("sign", "read", "", { more: side(L, T) }); s.line("known", "split", "yes", { more: side(R, L) });
    s.line("split", "page", "", { more: side([1, 0.167], L) }); s.line("split", "log", "", { more: side([1, 0.833], L) }); s.line("page", "join", "", { more: side(R, [0, 0.167]) }); s.line("log", "join", "", { more: side(R, [0, 0.833]) }); s.line("join", "end", "", { more: side(R, L) });
  }],
  ["uml", "state", "State", "states", (s) => {
    const st = (id, name, x, y, c) => s.box(id, name, x, y, 130, 56, `rounded=1;arcSize=30;whiteSpace=wrap;html=1;${C[c]}`);
    s.box("start", "", 60, 113, 30, 30, "ellipse;html=1;fillColor=#333333;strokeColor=#333333;"); st("new", "New", 160, 100, "blue"); st("paid", "Paid", 420, 100, "green"); st("sent", "Sent", 680, 100, "green"); st("off", "Cancelled", 290, 280, "red"); s.box("end", "", 730, 293, 30, 30, "ellipse;html=1;shape=endState;fillColor=#333333;strokeColor=#333333;");
    s.line("start", "new"); s.line("new", "paid", "pay"); s.line("paid", "sent", "ship"); s.line("new", "off", "cancel", { more: side(B, [0.25, 0]) }); s.line("paid", "off", "refund", { more: side(B, [0.75, 0]) }); s.line("sent", "end", "received", { more: side(B, T) }); s.line("off", "end", "", { more: side(R, L) });
  }],
  ["uml", "component", "Component", "components", (s) => {
    const co = (id, name, x, y, c) => s.box(id, `«component»<br><b>${name}</b>`, x, y, 170, 80, `shape=module;jettyWidth=16;jettyHeight=8;whiteSpace=wrap;html=1;spacingLeft=14;${C[c]}`);
    co("shop", "Web shop", 60, 180, "blue"); co("orders", "Orders", 400, 60, "green"); co("pay", "Payments", 400, 300, "green"); co("store", "Storage", 720, 180, "yellow");
    const uses = "edgeStyle=orthogonalEdgeStyle;rounded=0;html=1;endArrow=halfCircle;endFill=0;endSize=6;";
    s.line("shop", "orders", "orders API", { style: uses, more: side([1, 0.25], L) }); s.line("shop", "pay", "payments API", { style: uses, more: side([1, 0.75], L) }); s.line("orders", "store", "", { more: `dashed=1;${side(R, T)}` }); s.line("pay", "store", "", { more: `dashed=1;${side(R, B)}` });
  }],
  ["uml", "deployment", "Deployment", "deployment", (s) => {
    const cube = (id, name, x, y, w, h, c) => s.box(id, name, x, y, w, h, `verticalAlign=top;align=left;spacingTop=8;spacingLeft=2;spacingRight=12;shape=cube;size=12;direction=south;html=1;whiteSpace=wrap;${C[c]}`), on = (id, name, x, y, c) => s.box(id, name, x, y, 130, 46, BOX + C[c]);
    cube("phone", "«device» <b>Laptop</b>", 50, 160, 190, 130, "blue"); on("browser", "Browser", 74, 220, "blue"); cube("server", "«server» <b>App server</b>", 360, 50, 210, 350, "green"); on("nginx", "nginx", 390, 120, "green"); on("node", "Node app", 390, 210, "green"); on("jobs", "Job runner", 390, 300, "green"); cube("data", "«server» <b>Database server</b>", 690, 150, 210, 130, "yellow"); on("pg", "Postgres", 720, 210, "yellow");
    s.line("browser", "nginx", "https", { more: side(R, L) }); s.line("nginx", "node", "", { more: side(B, T) }); s.line("node", "jobs", "", { more: side(B, T) }); s.line("node", "pg", "tcp 5432", { more: side(R, L) });
  }],
  ["uml", "package", "Package", "packages", (s) => {
    const pk = (id, name, x, y, c) => s.box(id, name, x, y, 180, 90, `shape=folder;fontStyle=1;spacingTop=10;tabWidth=60;tabHeight=16;tabPosition=left;html=1;whiteSpace=wrap;${C[c]}`);
    pk("ui", "ui", 60, 170, "blue"); pk("domain", "domain", 370, 170, "green"); pk("db", "database", 680, 60, "yellow"); pk("mail", "mail", 680, 280, "yellow");
    const needs = "edgeStyle=orthogonalEdgeStyle;rounded=0;html=1;endArrow=open;endSize=10;dashed=1;";
    s.line("ui", "domain", "uses", { style: needs, more: side(R, L) }); s.line("db", "domain", "", { style: needs, more: side(L, [1, 0.3]) }); s.line("mail", "domain", "", { style: needs, more: side(L, [1, 0.8]) });
  }],
  ["dfd", "dfd-context", "Context (level 0)", "data-flow-context", (s) => {
    const out = (id, name, x, y) => s.box(id, name, x, y, 140, 60, `whiteSpace=wrap;html=1;${C.yellow}`);
    s.box("shop", two("0", "Web shop"), 390, 130, 170, 170, `ellipse;whiteSpace=wrap;html=1;fontSize=14;${C.green}`); out("customer", "Customer", 60, 80); out("supplier", "Supplier", 60, 290); out("bank", "Bank", 750, 80); out("post", "Delivery", 750, 290);
    s.line("customer", "shop", "order", { style: STRAIGHT }); s.line("shop", "supplier", "restock", { style: STRAIGHT }); s.line("shop", "bank", "payment", { style: STRAIGHT }); s.line("shop", "post", "parcel, address", { style: STRAIGHT });
  }],
  ["dfd", "dfd-level-1", "Level 1", "data-flow", (s) => {
    const p = (id, no, name, x, y) => s.box(id, two(no, name), x, y, 120, 120, `ellipse;whiteSpace=wrap;html=1;${C.green}`), store = (id, name, x, y) => s.box(id, name, x, y, 160, 40, `shape=partialRectangle;whiteSpace=wrap;html=1;left=0;right=0;${C.blue}`);
    s.box("customer", "Customer", 50, 90, 130, 60, `whiteSpace=wrap;html=1;${C.yellow}`); p("take", "1", "Take order", 290, 60); p("pay", "2", "Get paid", 560, 60); p("ship", "3", "Ship", 560, 290); store("orders", "Orders", 270, 330); store("stock", "Stock", 760, 330);
    s.line("customer", "take", "order"); s.line("take", "pay", "total"); s.line("take", "orders", "new order"); s.line("pay", "ship", "paid order"); s.line("ship", "orders", "status"); s.line("stock", "ship", "items");
  }],
  ["dfd", "dfd-level-2", "Level 2", "data-flow-details", (s) => {
    const p = (id, no, name, x, y, c = "green") => s.box(id, two(no, name), x, y, 110, 110, `ellipse;whiteSpace=wrap;html=1;${C[c]}`), store = (id, name, x, y) => s.box(id, name, x, y, 160, 40, `shape=partialRectangle;whiteSpace=wrap;html=1;left=0;right=0;${C.blue}`);
    s.box("customer", "Customer", 40, 85, 120, 60, `whiteSpace=wrap;html=1;${C.yellow}`); p("check", "1.1", "Check items", 250, 60); p("price", "1.2", "Work out price", 470, 60); p("write", "1.3", "Save order", 690, 60); p("tell", "1.4", "Confirm", 690, 290); store("stock", "Stock", 225, 325); store("prices", "Prices", 445, 325); store("orders", "Orders", 880, 95);
    s.line("customer", "check", "order"); s.line("check", "price", "items"); s.line("price", "write", "total"); s.line("stock", "check", "in stock?"); s.line("prices", "price", "price"); s.line("write", "orders", ""); s.line("write", "tell", "number"); s.line("tell", "customer", "confirmation", { more: side(B, B), at: [[745, 440], [100, 440]] });
  }],
  ["dfd", "dfd-gane-sarson", "Gane and Sarson", "data-flow-gane-sarson", (s) => {
    const p = (id, no, name, x, y) => { s.box(id, no, x, y, 150, 100, `swimlane;startSize=26;rounded=1;arcSize=12;html=1;collapsible=0;fontStyle=0;whiteSpace=wrap;${C.green}`); s.box(`${id}-name`, `<b>${name}</b>`, 0, 26, 150, 74, "text;html=1;align=center;verticalAlign=middle;whiteSpace=wrap;strokeColor=none;fillColor=none;", id); };
    const store = (id, no, name, x, y) => s.box(id, name, x, y, 170, 44, `html=1;shape=mxgraph.dfd.dataStoreID;align=left;spacingLeft=38;whiteSpace=wrap;${C.blue}`) && s.box(`${id}-no`, no, 0, 0, 30, 44, "text;html=1;align=center;verticalAlign=middle;strokeColor=none;fillColor=none;", id);
    s.box("customer", "Customer", 50, 150, 130, 70, `whiteSpace=wrap;html=1;shadow=0;${C.yellow}`); p("take", "1", "Take order", 290, 135); p("ship", "2", "Ship order", 610, 50); store("orders", "D1", "Orders", 600, 270); store("stock", "D2", "Stock", 840, 78);
    s.line("customer", "take", "order"); s.line("take", "ship", "paid order", { more: side([1, 0.3], L) }); s.line("take", "orders", "new order", { more: side([1, 0.75], L) }); s.line("stock", "ship", "", { more: side(L, R) }); s.line("ship", "orders", "status", { more: side(B, T) });
  }],
];
const dir = path.join(HERE, "templates");
for (const [, id, name, , make] of all) { const s = new Sheet(); make(s); fs.writeFileSync(path.join(dir, `${id}.drawio`), s.text(name)); }
fs.writeFileSync(path.join(dir, "index.json"), `[\n${all.map(([group, id, name, file]) => `  ${JSON.stringify({ id, group, name, file })}`).join(",\n")}\n]\n`);
console.log(`${all.length} templates`);
