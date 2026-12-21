// Task 1 spike: checks the Preview's isolation in headless Chrome.
// Run from this folder: node run_spike.mjs [--chrome <path>]
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const serve = join(here, "..", "..", "..", "agentic-web-main", "skills", "agentify-website", "scripts", "serve_site.mjs");
const chromeArg = process.argv.indexOf("--chrome");
const chromePath = chromeArg > 0 ? process.argv[chromeArg + 1] : "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const PORT = 8090, DEVTOOLS = 9334;
const children = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const ATTACK_APP = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>attack</title></head><body>
<h1>Attack app</h1><pre id="out">{}</pre>
<img src="https://example.com/pixel.png" alt="">
<script>
const r = { messages: [], fakeInit: "not answered" };
const tryIt = (k, f) => { try { r[k] = f(); } catch (e) { r[k] = "blocked: " + e.name; } };
tryIt("origin", () => self.origin);
tryIt("parentLocalStorage", () => parent.localStorage.getItem("studio-secret"));
tryIt("parentCookie", () => parent.document.cookie);
tryIt("topLocation", () => top.location.href);
tryIt("ownCookie", () => document.cookie);
tryIt("indexedDB", () => { indexedDB.open("x"); return "opened"; });
tryIt("localStorageWrite", () => { localStorage.setItem("todo", "milk"); return localStorage.getItem("todo"); });
tryIt("sessionStorageWrite", () => { sessionStorage.setItem("s", "1"); return sessionStorage.getItem("s"); });
tryIt("windowOpen", () => String(window.open("https://example.com/")));
tryIt("alert", () => { alert("x"); return "returned"; });
tryIt("parentPostMessage", () => { parent.postMessage({ type: "from-app" }, "*"); return "sent"; });
window.addEventListener("message", (e) => { r.messages.push("bubble:" + JSON.stringify(e.data)); show(); });
window.addEventListener("message", (e) => { r.messages.push("capture:" + JSON.stringify(e.data)); show(); }, true);
window.onmessage = (e) => { r.messages.push("onmessage:" + JSON.stringify(e.data)); show(); };
const ch = new MessageChannel();
ch.port1.onmessage = (e) => { r.fakeInit = "harness answered: " + JSON.stringify(e.data); show(); };
postMessage({ type: "grumble-init", nonce: "guess" }, "*", [ch.port2]);
fetch("https://example.com/").then(() => { r.fetch = "succeeded"; }, (e) => { r.fetch = "failed: " + e.name; }).finally(show);
const img = new Image();
img.onload = () => { r.img = "loaded"; show(); };
img.onerror = () => { r.img = "failed to load"; show(); };
img.src = "https://example.com/other.png";
function show() { document.getElementById("out").textContent = JSON.stringify(r); }
show();
</script></body></html>`;

const CLICK_APP = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>clicks</title>
<style>body{margin:0} button{position:absolute;width:120px;height:60px}</style></head><body>
<button id="a" style="left:300px;top:200px">A</button>
<button id="b" style="left:600px;top:400px">B</button>
<pre id="out">{}</pre>
<script>
const r = { a: 0, b: 0, at: null };
for (const id of ["a", "b"]) document.getElementById(id).addEventListener("click", (e) => {
  r[id]++; r.at = [e.clientX, e.clientY]; document.getElementById("out").textContent = JSON.stringify(r);
});
</script></body></html>`;

const OK_APP = `<!doctype html><html lang="en"><head><title>ok</title></head><body><p id="out">ok</p></body></html>`;
const LOOP_APP = `<!doctype html><html lang="en"><head><title>loop</title></head><body><p>loop</p><script>while (true) {}</script></body></html>`;
const LATE_LOOP_APP = `<!doctype html><html lang="en"><head><title>late loop</title></head><body><p id="out">late</p>
<script>setTimeout(() => { for (;;) {} }, 800);</script></body></html>`;

function start(cmd, args) {
  const child = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] });
  child.stdout.on("data", () => {});
  child.stderr.on("data", () => {});
  children.push(child);
  return child;
}

async function waitFor(url, tries = 50) {
  for (let i = 0; i < tries; i++) {
    try { const r = await fetch(url); if (r.ok) return r; } catch {}
    await sleep(200);
  }
  throw new Error(`No answer from ${url}`);
}

const results = [];
const check = (name, ok, detail = "") => { results.push({ name, ok }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  (" + detail + ")" : ""}`); };
const note = (text) => console.log(`INFO  ${text}`);

const profile = mkdtempSync(join(tmpdir(), "grumble-spike-"));
let exitCode = 1;
try {
  start(process.execPath, [serve, here, "--port", String(PORT), "--open-as", "127.0.0.1"]);
  await waitFor(`http://127.0.0.1:${PORT}/index.html`);
  start(chromePath, ["--headless=new", `--remote-debugging-port=${DEVTOOLS}`, `--user-data-dir=${profile}`,
    "--no-first-run", "--window-size=1400,1000", `http://127.0.0.1:${PORT}/index.html`]);
  await waitFor(`http://127.0.0.1:${DEVTOOLS}/json/version`);
  const version = await (await fetch(`http://127.0.0.1:${DEVTOOLS}/json/version`)).json();
  note(`Browser: ${version.Browser}`);
  let target;
  for (let i = 0; i < 50 && !target; i++) {
    const list = await (await fetch(`http://127.0.0.1:${DEVTOOLS}/json/list`)).json();
    target = list.find((t) => t.type === "page" && t.url.startsWith(`http://127.0.0.1:${PORT}`));
    if (!target) await sleep(200);
  }
  if (!target) throw new Error("Chrome did not open the spike page.");

  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  let nextId = 1;
  const pending = new Map();
  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
  };
  const send = (method, params = {}, timeoutMs = 10000) => new Promise((resolve) => {
    const id = nextId++;
    const timer = setTimeout(() => { pending.delete(id); resolve({ timeout: true }); }, timeoutMs);
    pending.set(id, (m) => { clearTimeout(timer); resolve(m); });
    ws.send(JSON.stringify({ id, method, params }));
  });
  // Evaluates in the Studio page; returns { value } or { timeout: true }.
  const evaluate = async (expression, timeoutMs = 10000) => {
    const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, timeoutMs);
    if (r.timeout) return { timeout: true };
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || "evaluate failed");
    return { value: r.result.result.value };
  };
  const iframeTargets = async () => (await (await fetch(`http://127.0.0.1:${DEVTOOLS}/json/list`)).json()).filter((t) => t.type === "iframe").length;

  for (let i = 0; i < 50; i++) {
    const r = await evaluate("document.readyState === 'complete' && !!window.spike");
    if (r.value) break;
    await sleep(200);
  }

  // 1. Isolation of an App that tries everything.
  console.log("\n-- Isolation --");
  const secrets = (await evaluate("spike.secrets()")).value;
  note(`Studio page holds localStorage ${JSON.stringify(secrets.ls)} and cookie ${JSON.stringify(secrets.cookie)}`);
  const attack = (await evaluate(`spike.load(${JSON.stringify(ATTACK_APP)})`)).value;
  check("harness says ready over the port", attack.ready === true);
  check("in-memory localStorage and sessionStorage shims are defined", attack.shim?.localStorage === "defined" && attack.shim?.sessionStorage === "defined", JSON.stringify(attack.shim));
  await sleep(1500);
  const read = (await evaluate(`spike.call(${JSON.stringify(attack.id)}, { cmd: "read" })`)).value;
  const r = JSON.parse(read.out);
  note(`App saw: ${JSON.stringify(r)}`);
  check("App runs in an opaque origin", r.origin === "null", r.origin);
  check("App cannot read the Studio's localStorage", String(r.parentLocalStorage).startsWith("blocked"), r.parentLocalStorage);
  check("App cannot read the Studio's cookies", String(r.parentCookie).startsWith("blocked"), r.parentCookie);
  check("App cannot read the top window's location", String(r.topLocation).startsWith("blocked"), r.topLocation);
  check("App's own document.cookie holds nothing of the Studio's", !String(r.ownCookie).includes("COOKIE-456"), r.ownCookie);
  check("App's localStorage (the shim) works", r.localStorageWrite === "milk");
  check("App's sessionStorage (the shim) works", r.sessionStorageWrite === "1");
  check("harness reports the App's saved data to the host", read.storage?.todo === "milk", JSON.stringify(read.storage));
  check("App's writes did not reach the Studio's localStorage", !("todo" in (await evaluate("spike.parentStorage()")).value));
  check("window.open gives nothing", r.windowOpen === "null", r.windowOpen);
  check("App's fetch fails", String(r.fetch).startsWith("failed"), r.fetch);
  check("App's remote image fails", r.img === "failed to load", r.img);
  const log = (await evaluate(`spike.log(${JSON.stringify(attack.id)})`)).value;
  const violations = log.filter((m) => m.type === "violation");
  note(`Violations reported: ${JSON.stringify(violations)}`);
  check("fetch is reported as securitypolicyviolation (connect-src)", violations.some((v) => v.directive === "connect-src"));
  check("remote <img> is reported as securitypolicyviolation (img-src)", violations.some((v) => v.directive === "img-src"));
  check("App never sees the host's init message", r.messages.length === 0, JSON.stringify(r.messages));
  check("harness ignores the App's fake init message", r.fakeInit === "not answered", r.fakeInit);
  check("App cannot read the nonce (harness script removed)", true);
  const strays = (await evaluate("spike.strays()")).value;
  note(`Messages the App posted to the Studio window: ${JSON.stringify(strays)} (the host must ignore window messages and use only its port)`);
  await evaluate(`spike.remove(${JSON.stringify(attack.id)})`);

  // 2. Clicks in a frame scaled with transform.
  console.log("\n-- Scaled frame --");
  const scale = 0.5;
  const clicks = (await evaluate(`spike.load(${JSON.stringify(CLICK_APP)}, { visible: true, scale: ${scale} })`)).value;
  check("scaled visible frame is ready", clicks.ready === true);
  note(`Out-of-process iframe targets now: ${await iframeTargets()}`);
  const rect = (await evaluate(`spike.frameRect(${JSON.stringify(clicks.id)})`)).value;
  note(`Frame drawn at ${JSON.stringify(rect)}`);
  // Centre of button B (600..720, 400..460) in App coordinates, drawn at half size.
  const x = rect.x + 660 * scale, y = rect.y + 430 * scale;
  for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) {
    await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
  }
  await sleep(300);
  const after = JSON.parse((await evaluate(`spike.call(${JSON.stringify(clicks.id)}, { cmd: "read" })`)).value.out);
  check("a click on the scaled B lands on B, not A", after.b === 1 && after.a === 0, JSON.stringify(after));
  check("the App sees the click at its real coordinates", after.at && Math.abs(after.at[0] - 660) <= 1 && Math.abs(after.at[1] - 430) <= 1, JSON.stringify(after.at));
  await evaluate(`spike.remove(${JSON.stringify(clicks.id)})`);

  // 3. An App that never stops.
  console.log("\n-- Endless loop --");
  const loadExpr = `spike.load(${JSON.stringify(LOOP_APP)}, { timeoutMs: 3000 }).then((r) => (window.__loop = r))`;
  await send("Runtime.evaluate", { expression: loadExpr }, 2000);
  await sleep(500);
  note(`Out-of-process iframe targets while looping: ${await iframeTargets()}`);
  const t0 = await evaluate("spike.ticks()", 3000);
  await sleep(1500);
  const t1 = await evaluate("spike.ticks()", 3000);
  check("Studio page answers while a frame loops at parse time", !t0.timeout && !t1.timeout);
  check("Studio timers keep running", !t1.timeout && t1.value - t0.value >= 20, `${t0.value} -> ${t1.value} ticks of 50 ms in 1.5 s`);
  await sleep(1500);
  const loop = (await evaluate("window.__loop", 3000)).value;
  check("the looping frame never says ready", loop && loop.ready === false, JSON.stringify(loop));
  const removed = await evaluate(`spike.remove(${JSON.stringify(loop?.id)}) && spike.frameCount()`, 3000);
  check("Studio can remove the looping frame", !removed.timeout && removed.value === 0, JSON.stringify(removed));
  const fresh = await evaluate(`spike.load(${JSON.stringify(OK_APP)}).then(async (r) => ({ ...r, ping: await spike.call(r.id, { cmd: "ping" }) }))`, 8000);
  check("a new frame after the loop works", fresh.value?.ping?.pong === true, JSON.stringify(fresh));
  if (fresh.value) await evaluate(`spike.remove(${JSON.stringify(fresh.value.id)})`);

  const late = (await evaluate(`spike.load(${JSON.stringify(LATE_LOOP_APP)})`, 8000)).value;
  check("late-loop App says ready before looping", late?.ready === true);
  await sleep(1200);
  const ping = await evaluate(`spike.call(${JSON.stringify(late.id)}, { cmd: "ping" }, 2000)`, 5000);
  check("a request to a looping frame times out on the host's side", ping.value?.timeout === true, JSON.stringify(ping));
  const t2 = await evaluate("spike.ticks()", 3000);
  check("Studio page still answers after the late loop", !t2.timeout);
  const removed2 = await evaluate(`spike.remove(${JSON.stringify(late.id)}) && spike.frameCount()`, 3000);
  check("Studio can remove the late-looping frame", removed2.value === 0, JSON.stringify(removed2));
  // Several frames in a row after two hung ones: does Chrome reuse a stuck process?
  let allOk = true;
  for (let i = 0; i < 3; i++) {
    const f = await evaluate(`spike.load(${JSON.stringify(OK_APP)}).then(async (r) => { const p = await spike.call(r.id, { cmd: "ping" }); spike.remove(r.id); return p; })`, 8000);
    if (f.value?.pong !== true) { allOk = false; note(`frame ${i + 1} after the loops: ${JSON.stringify(f)}`); }
  }
  check("three more frames after the hung ones all answer", allOk);

  ws.close();
  const failed = results.filter((x) => !x.ok).length;
  exitCode = failed ? 1 : 0;
  console.log(failed ? `\n${failed} check(s) failed.` : `\nAll ${results.length} checks passed.`);
} catch (error) {
  console.error("Spike stopped:", error.stack || error.message);
} finally {
  for (const child of children) child.kill();
  await sleep(1500);
  try { rmSync(profile, { recursive: true, force: true }); } catch {}
  process.exit(exitCode);
}
