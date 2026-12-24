// Headless Chrome for the browser checks: serves the site, opens a page and drives it
// over the DevTools protocol. No dependencies: Node 22's fetch and WebSocket.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
export const SITE_DIR = resolve(here, "..");
const SERVE = resolve(here, "..", "..", "..", "..", "agentic-web-main", "skills", "agentify-website", "scripts", "serve_site.mjs");
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const CHROME_PATHS = [
  process.env.CHROME_PATH,
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
].filter(Boolean);

async function waitFor(url, tries = 75) {
  for (let i = 0; i < tries; i++) {
    try { const r = await fetch(url); if (r.ok) return r; } catch {}
    await sleep(200);
  }
  throw new Error(`No answer from ${url}`);
}

/**
 * Serve the site and open it in headless Chrome.
 *
 * :param options.port: The site's port.
 * :param options.devtools: Chrome's remote debugging port.
 * :param options.path: The page to open.
 * :param options.chrome: Chrome's path; else CHROME_PATH or the usual places.
 * :return: A Browser with evaluate(), send(), click() and close().
 */
export async function openSite({ port = 8095, devtools = 9340, path = "/", chrome, width = 1400, height = 1000 } = {}) {
  const children = [];
  const chromePath = chrome || CHROME_PATHS.find((p) => existsSync(p));
  if (!chromePath) throw new Error("Chrome not found. Set CHROME_PATH.");
  const profile = mkdtempSync(join(tmpdir(), "grumble-check-"));
  const close = async () => {
    for (const child of children) child.kill();
    await sleep(1000);
    try { rmSync(profile, { recursive: true, force: true }); } catch {}
  };
  try {
    const server = spawn(process.execPath, [SERVE, SITE_DIR, "--port", String(port), "--open-as", "127.0.0.1"], { stdio: "ignore" });
    children.push(server);
    const origin = `http://127.0.0.1:${port}`;
    await waitFor(`${origin}/agent-manifest.json`);
    children.push(spawn(chromePath, ["--headless=new", `--remote-debugging-port=${devtools}`, `--user-data-dir=${profile}`,
      "--no-first-run", "--no-default-browser-check", "--autoplay-policy=no-user-gesture-required", `--window-size=${width},${height}`, "about:blank"], { stdio: "ignore" }));
    await waitFor(`http://127.0.0.1:${devtools}/json/version`);
    let target;
    for (let i = 0; i < 50 && !target; i++) {
      target = (await (await fetch(`http://127.0.0.1:${devtools}/json/list`)).json()).find((t) => t.type === "page");
      if (!target) await sleep(200);
    }
    const browser = new Browser(target.webSocketDebuggerUrl, origin, close);
    await browser.connect();
    await browser.goto(path);
    return browser;
  } catch (error) {
    await close();
    throw error;
  }
}

export class Browser {
  constructor(wsUrl, origin, close) {
    this.wsUrl = wsUrl;
    this.origin = origin;
    this.closeAll = close;
    this.nextId = 0;
    this.pending = new Map();
    this.logs = [];
    this.loaded = false;
  }

  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => { this.ws.onopen = resolve; this.ws.onerror = reject; });
    this.ws.onmessage = (event) => {
      const m = JSON.parse(event.data);
      if (m.id && this.pending.has(m.id)) { this.pending.get(m.id)(m); this.pending.delete(m.id); return; }
      if (m.method === "Page.loadEventFired") this.loaded = true;
      if (m.method === "Runtime.consoleAPICalled") this.logs.push(`console.${m.params.type}: ${m.params.args.map((a) => a.value ?? a.description).join(" ")}`);
      if (m.method === "Runtime.exceptionThrown") this.logs.push(`exception: ${m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text}`);
    };
    await this.send("Page.enable");
    await this.send("Runtime.enable");
  }

  /** Send a DevTools command. :return: The reply, or {timeout: true}. */
  send(method, params = {}, timeoutMs = 15000) {
    const id = ++this.nextId;
    return new Promise((resolve) => {
      const timer = setTimeout(() => { this.pending.delete(id); resolve({ timeout: true }); }, timeoutMs);
      this.pending.set(id, (m) => { clearTimeout(timer); resolve(m); });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  /** Open a page of the site and wait for its load event. */
  async goto(path) {
    this.loaded = false;
    await this.send("Page.navigate", { url: this.origin + path });
    for (let i = 0; i < 75 && !this.loaded; i++) await sleep(200);
    if (!this.loaded) throw new Error(`${path} did not load.`);
  }

  async reload() {
    this.loaded = false;
    await this.send("Page.reload");
    for (let i = 0; i < 75 && !this.loaded; i++) await sleep(200);
  }

  /**
   * Evaluate an expression in the page, awaiting a promise.
   *
   * :return: The value, or throws with the page's exception.
   */
  async evaluate(expression, timeoutMs = 15000) {
    const r = await this.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, timeoutMs);
    if (r.timeout) throw new Error(`Timed out: ${expression.slice(0, 80)}`);
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text);
    return r.result.result.value;
  }

  /** Wait until an expression is truthy. :return: Its value. */
  async until(expression, timeoutMs = 10000) {
    const end = Date.now() + timeoutMs;
    let value;
    while (Date.now() < end) {
      value = await this.evaluate(expression);
      if (value) return value;
      await sleep(100);
    }
    throw new Error(`Never true: ${expression}`);
  }

  /** A real mouse click at page coordinates. */
  async click(x, y) {
    for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) {
      await this.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
    }
  }

  /** :return: A PNG screenshot as a Buffer. */
  async screenshot() {
    const r = await this.send("Page.captureScreenshot", { format: "png" });
    return Buffer.from(r.result.data, "base64");
  }

  async close() {
    try { this.ws.close(); } catch {}
    await this.closeAll();
  }
}

/** Collects named checks and prints PASS or FAIL for each. */
export class Checks {
  constructor() { this.results = []; }
  check(name, ok, detail = "") {
    this.results.push({ name, ok: !!ok });
    console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  }
  get failed() { return this.results.filter((r) => !r.ok).length; }
  summary() {
    console.log(this.failed ? `\n${this.failed} of ${this.results.length} checks failed.` : `\nAll ${this.results.length} checks passed.`);
    return this.failed ? 1 : 0;
  }
}
