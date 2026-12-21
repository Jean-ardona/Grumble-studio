// Unit tests for js/app-validator.js. Run from Grumble-studio/: node --test site/studio/tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import { AppValidator } from "../js/app-validator.js";

// A clean App that uses things close to the rules without breaking them: an SVG namespace
// URL, an in-page link, a data: image, page text that says "message" and shows a URL,
// rect.top and parentNode in code, and its own confirm() method on an object.
const CLEAN = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Orders</title>
<style>
  body { font: 16px/1.5 system-ui; margin: 0; padding: 16px; background: linear-gradient(#fff, #eef); }
  .logo { background-image: url("data:image/gif;base64,R0lGODlhAQABAAAAACw="); }
</style>
</head>
<body>
<a href="#list">Skip to the list</a>
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" aria-hidden="true"><circle cx="12" cy="12" r="10"/></svg>
<p>Leave a message for the shop, or visit https://example.com in your own browser.</p>
<label for="order">New order</label>
<input id="order" data-testid="order-input">
<button data-testid="add-order" onclick="addOrder()">Add</button>
<ul id="list" data-testid="order-list"></ul>
<script>
  const orders = JSON.parse(localStorage.getItem("orders") || "[]");
  const dialog = { confirm(text) { return text.length > 0; } };
  function render() {
    const list = document.getElementById("list");
    list.replaceChildren(...orders.map((o) => {
      const li = document.createElement("li");
      li.dataset.testid = "order-item";
      li.textContent = o;
      return li;
    }));
    const rect = list.getBoundingClientRect();
    list.dataset.top = rect.top.toFixed(0);
    if (list.parentNode) list.parentNode.dataset.count = String(orders.length);
  }
  function addOrder() {
    const input = document.getElementById("order");
    if (!dialog.confirm(input.value)) return;
    orders.push(input.value);
    localStorage.setItem("orders", JSON.stringify(orders));
    input.value = "";
    render();
  }
  render();
</script>
</body>
</html>
`;

/** CLEAN with a snippet added just before </script> (in code) or </body> (in markup). */
const inScript = (code) => CLEAN.replace("  render();\n</script>", `  render();\n  ${code}\n</script>`);
const inBody = (markup) => CLEAN.replace("</body>", `${markup}\n</body>`);

function assertRefused(html, rule, reasonPart) {
  const r = AppValidator.validate(html);
  assert.equal(r.ok, false, `expected rule ${rule} to refuse`);
  assert.equal(r.field, "html");
  assert.ok(r.problems.some((p) => p.rule === rule), `rule ${rule} not in ${JSON.stringify(r.problems)}`);
  assert.match(r.reason, /^Not saved\. /);
  if (reasonPart) assert.match(r.reason, reasonPart);
  return r;
}

test("a clean App is accepted, with its size", () => {
  const r = AppValidator.validate(CLEAN);
  assert.equal(r.ok, true, r.reason);
  assert.equal(r.bytes, Buffer.byteLength(CLEAN, "utf8"));
});

test("an App of exactly 61,440 bytes is accepted; one byte more is refused", () => {
  // Pad with a comment that holds 2-byte characters, so the size is counted in UTF-8.
  const pad = (n) => {
    const head = CLEAN.replace("</body>", "<!--");
    const tail = "-->\n</body>\n</html>\n";
    const base = Buffer.byteLength(head + tail, "utf8");
    const room = n - base;
    const twoByte = "é".repeat(Math.floor(room / 2));
    return head + twoByte + "x".repeat(room - Buffer.byteLength(twoByte, "utf8")) + tail;
  };
  const exact = pad(61440);
  assert.equal(Buffer.byteLength(exact, "utf8"), 61440);
  assert.ok(exact.length < 61440, "the padding must hold multi-byte characters");
  const ok = AppValidator.validate(exact);
  assert.equal(ok.ok, true, ok.reason);
  assert.equal(ok.bytes, 61440);

  const over = pad(61441);
  const r = assertRefused(over, "size", /61441 bytes; the limit is 61440/);
  assert.equal(r.bytes, 61441);
});

// One App per refusal in design "App validator".
const refusals = [
  ["empty", "", /missing/],
  ["empty", "   \n ", /missing/],
  ["doctype", CLEAN.replace("<!doctype html>\n", ""), /<!doctype html>/],
  ["structure", CLEAN.replace("<html lang=\"en\">", "").replace("</html>", ""), /no <html>/],
  ["structure", CLEAN.replace("<head>", "").replace("</head>", ""), /no <head>/],
  ["structure", CLEAN.replace("<body>", "").replace("</body>", ""), /no <body>/],
  ["remote-url", inBody('<script src="https://cdn.example.com/lib.js"></script>'), /loads src="https:\/\/cdn\.example\.com\/lib\.js/],
  ["remote-url", inBody('<img src="http://example.com/a.png" alt="">'), /loads src="http:/],
  ["remote-url", inBody('<img src="//example.com/a.png" alt="">'), /\/\/example\.com/],
  ["remote-url", inBody('<a href="https://example.com/">Shop</a>'), /href="https:/],
  ["remote-url", inBody('<form action="https://example.com/send"></form>'), /action="https:/],
  ["remote-url", inBody('<img srcset="https://example.com/a.png 2x" alt="">'), /srcset/],
  ["remote-url", inScript('new Image().src = "https://example.com/t.gif";'), /src = "https:/],
  ["remote-url", inScript('img.setAttribute("src", "https://example.com/t.gif");'), /setAttribute/],
  ["remote-url", CLEAN.replace("background: linear-gradient(#fff, #eef);", "background: url(https://example.com/bg.png);"), /in CSS/],
  ["remote-url", CLEAN.replace("background: linear-gradient(#fff, #eef);", "background: url('//example.com/bg.png');"), /in CSS/],
  ["import", CLEAN.replace("<style>", "<style>\n@import 'theme.css';"), /@import/],
  ["external-script", inBody('<script src="app.js"></script>'), /script file/],
  ["external-link", CLEAN.replace("<title>", '<link rel="stylesheet" href="app.css"><title>'), /<link>/],
  ["fetch", inScript('fetch("/api/orders");'), /uses fetch/],
  ["fetch", inScript("const get = window.fetch;"), /uses fetch/],
  ["xhr", inScript("new XMLHttpRequest();"), /XMLHttpRequest/],
  ["websocket", inScript('new WebSocket("wss://example.com");'), /WebSocket/],
  ["eventsource", inScript('new EventSource("/events");'), /EventSource/],
  ["beacon", inScript('navigator.sendBeacon("/log", "x");'), /sendBeacon/],
  ["import-scripts", inScript('importScripts("x.js");'), /importScripts/],
  ["dynamic-import", inScript('import("./x.js");'), /import\(\)/],
  ["window-open", inScript('window.open("#");'), /window\.open/],
  ["navigation", inScript('location.assign("/other");'), /location\.assign/],
  ["navigation", inScript('location.replace("/other");'), /location\.assign or location\.replace/],
  ["navigation", inScript('location.href = "/other";'), /setting location/],
  ["navigation", inScript('window.location = "/other";'), /setting location/],
  ["top-parent", inScript("top.document.title = 'x';"), /top or parent/],
  ["top-parent", inScript("window.parent.focus();"), /top or parent/],
  ["dialog", inScript('alert("Saved");'), /alert, confirm or prompt/],
  ["dialog", inScript('if (window.confirm("Delete?")) render();'), /alert, confirm or prompt/],
  ["dialog", inBody('<button onclick="prompt(\'Name?\')">Name</button>'), /alert, confirm or prompt/],
  ["iframe", inBody('<iframe srcdoc="<p>x</p>"></iframe>'), /<iframe>/],
  ["object", inBody('<object data="x.svg"></object>'), /<object>/],
  ["embed", inBody('<embed src="x.svg">'), /<embed>/],
  ["base", CLEAN.replace("<title>", '<base href="/"><title>'), /<base>/],
  ["meta-http-equiv", CLEAN.replace("<title>", '<meta http-equiv="refresh" content="0"><title>'), /http-equiv/],
  ["harness", inScript('window.postMessage("done", "*");'), /postMessage/],
  ["harness", inScript("new MessageChannel();"), /MessageChannel/],
  ["harness", inScript("MessagePort.prototype.start = () => {};"), /MessagePort/],
  ["harness", inScript("window.onmessage = () => {};"), /onmessage/],
  ["harness", inScript('addEventListener("message", () => {});'), /"message" events/],
  ["harness", inScript("window.__grumbleResults = [];"), /__grumble/],
];

for (const [rule, html, reason] of refusals) {
  test(`refused (${rule}): ${reason}`, () => {
    assertRefused(html, rule, reason);
  });
}

test("a refusal names the line of the problem", () => {
  const html = inScript('fetch("/api");');
  const line = html.split("\n").findIndex((l) => l.includes('fetch("/api")')) + 1;
  const r = assertRefused(html, "fetch");
  assert.equal(r.problems[0].line, line);
  assert.match(r.reason, new RegExp(`Line ${line}: the App uses fetch`));
});

test("several problems are reported together, at most five, in line order", () => {
  const html = inScript(['fetch("/a");', 'alert("b");', "new WebSocket('c');", "top.x = 1;", "new EventSource('/e');", "navigator.sendBeacon('/f');"].join("\n  "))
    .replace("<!doctype html>\n", "");
  const r = AppValidator.validate(html);
  assert.equal(r.ok, false);
  assert.equal(r.problems.length, 5);
  const lines = r.problems.map((p) => p.line);
  assert.deepEqual(lines, [...lines].sort((a, b) => a - b));
  assert.match(r.reason, /\(2 more problems not shown\.\)$/);
});

test("the word message in page text and an own confirm() method are allowed", () => {
  const r = AppValidator.validate(inBody("<p>Your message was \"message\".</p>"));
  assert.equal(r.ok, true, r.reason);
});

test("odd input never throws", () => {
  for (const value of [undefined, null, 0, 42, {}, [], true]) {
    const r = AppValidator.validate(value);
    assert.equal(r.ok, false);
    assert.equal(r.field, "html");
    assert.equal(r.problems[0].rule, "empty");
  }
});
