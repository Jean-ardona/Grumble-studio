// End-to-end check of the prototype: serves Agent Studio on 127.0.0.1:8080 and Gérard on
// localhost:8081, opens Studio in headless Chrome, runs one turn on the runtime's
// scripted mock model (no API key), and checks that Gérard's bridge received the exact
// app the studio sent, as private data, and reviewed it.
//
// Run from this folder: node run_check.mjs [--chrome <path>]
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const serve = join(here, "..", "..", "agentic-web-main", "skills", "agentify-website", "scripts", "serve_site.mjs");
const chromeArg = process.argv.indexOf("--chrome");
const chromePath = chromeArg > 0 ? process.argv[chromeArg + 1] : "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const children = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function start(cmd, args) {
  const child = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] });
  child.stdout.on("data", () => {});
  child.stderr.on("data", (d) => process.stderr.write(`[${args[1] || cmd}] ${d}`));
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

const profile = mkdtempSync(join(tmpdir(), "studio-proto-"));
let exitCode = 1;
try {
  start(process.execPath, [serve, join(here, "studio"), "--port", "8080", "--open-as", "127.0.0.1"]);
  start(process.execPath, [serve, join(here, "gerard"), "--port", "8081", "--open-as", "localhost"]);
  await waitFor("http://127.0.0.1:8080/agent-manifest.json");
  const peerManifest = await waitFor("http://localhost:8081/agent-manifest.json");
  console.log(`Gérard's manifest CORS header: ${peerManifest.headers.get("access-control-allow-origin")}`);

  start(chromePath, ["--headless=new", "--remote-debugging-port=9333", `--user-data-dir=${profile}`, "--no-first-run", "http://127.0.0.1:8080/"]);
  await waitFor("http://127.0.0.1:9333/json/version");
  let target;
  for (let i = 0; i < 50 && !target; i++) {
    const list = await (await fetch("http://127.0.0.1:9333/json/list")).json();
    target = list.find((t) => t.type === "page" && t.url.startsWith("http://127.0.0.1:8080"));
    if (!target) await sleep(200);
  }
  if (!target) throw new Error("Chrome did not open the studio page.");

  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  let nextId = 1;
  const pending = new Map();
  const logs = [];
  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); return; }
    if (msg.method === "Runtime.consoleAPICalled") logs.push(`console.${msg.params.type}: ${msg.params.args.map((a) => a.value ?? a.description).join(" ")}`);
    if (msg.method === "Runtime.exceptionThrown") logs.push(`exception: ${msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text}`);
  };
  const send = (method, params = {}) => new Promise((resolve) => {
    const id = nextId++;
    pending.set(id, resolve);
    ws.send(JSON.stringify({ id, method, params }));
  });
  await send("Runtime.enable");

  // Wait until the runtime has booted, retrying while the page loads or reloads.
  let booted = false;
  for (let i = 0; i < 100 && !booted; i++) {
    const probe = await send("Runtime.evaluate", { expression: "document.readyState === 'complete' && !!window.__studioEngine", returnByValue: true });
    booted = probe.result?.result?.value === true;
    if (!booted) await sleep(200);
  }
  if (!booted) throw new Error("The studio's runtime did not boot within 20 s.");
  await sleep(1000);

  const script = `(async () => {
    for (let i = 0; i < 100 && !window.__studioEngine; i++) await new Promise(r => setTimeout(r, 200));
    const engine = window.__studioEngine;
    if (!engine) return JSON.stringify({ error: "runtime did not boot: " + document.querySelector("#assistant-status")?.textContent });
    const consents = [];
    engine.onConsent = async (info) => { consents.push({ label: info.peerLabel, origin: info.peerOrigin, request: info.requestText }); return "allow"; };
    const result = await engine.runTurn("Please ask Gerard to review my app.");
    return JSON.stringify({ text: result.text, sent: window.__studioSent, consents });
  })()`;
  const reply = await Promise.race([
    send("Runtime.evaluate", { expression: script, awaitPromise: true, returnByValue: true }),
    sleep(90000).then(() => ({ timeout: true })),
  ]);
  ws.close();
  if (reply.timeout) throw new Error("The turn did not finish within 90 s.");
  if (reply.error) throw new Error(`DevTools error: ${JSON.stringify(reply.error)}`);
  if (reply.result?.exceptionDetails) throw new Error(reply.result.exceptionDetails.exception?.description || "evaluate failed");
  const out = JSON.parse(reply.result.result.value);
  for (const line of logs) console.log(line);
  if (out.error) throw new Error(out.error);

  console.log("\nConsent cards:", JSON.stringify(out.consents));
  console.log("Studio sent:", JSON.stringify({ bytes: out.sent?.bytes, sha256: out.sent?.sha256, smallestTargetPx: out.sent?.metrics?.smallestTargetPx }));
  console.log("\nFinal answer of the studio's agent:\n" + out.text + "\n");

  const text = out.text.replace(/\\"/g, '"');
  const checks = [
    ["a consent card named Gérard's origin", out.consents.some((c) => c.origin.includes("localhost:8081"))],
    ["the studio measured the preview", typeof out.sent?.metrics?.smallestTargetPx === "number"],
    ["Gérard received the same SHA-256 as the studio sent", !!out.sent && text.includes(out.sent.sha256)],
    ["Gérard received the same byte count", !!out.sent && text.includes(`"received":{"bytes":${out.sent.bytes}`)],
    ["Gérard's code found the tiny text", text.includes("text-too-small")],
    ["Gérard's code found the low contrast", text.includes("low-contrast")],
    ["Gérard's code found the unlabelled field", text.includes("field-without-label")],
    ["Gérard used the studio's screen measurement", text.includes("tap-target-too-small")],
    ["the app's code never reached the model's text", !text.includes("document.querySelector(\"#add\")")],
  ];
  let failed = 0;
  for (const [name, ok] of checks) { console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); if (!ok) failed++; }
  exitCode = failed ? 1 : 0;
  console.log(failed ? `\n${failed} check(s) failed.` : "\nAll checks passed.");
} catch (error) {
  console.error("Check stopped:", error.message);
} finally {
  for (const child of children) child.kill();
  await sleep(1500);
  try { rmSync(profile, { recursive: true, force: true }); } catch {}
  process.exit(exitCode);
}
