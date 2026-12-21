// Throwaway spike for task 1: the Preview's sandbox, CSP and a minimal harness.
// The real code goes in js/preview-host.js and js/harness.js (task 6).

const CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; " +
  "img-src data: blob:; font-src data:; media-src data: blob:; form-action 'none'; base-uri 'none'";

// Runs first in every App frame. Keeps its own references before the App can change them.
function harness(cfg) {
  const me = document.currentScript;
  const P = window.parent;
  const addEL = EventTarget.prototype.addEventListener;
  const post = MessagePort.prototype.postMessage;
  const startPort = MessagePort.prototype.start;
  const stopImm = Event.prototype.stopImmediatePropagation;
  const getter = (proto, key) => Object.getOwnPropertyDescriptor(proto, key).get;
  const evData = getter(MessageEvent.prototype, "data");
  const evSource = getter(MessageEvent.prototype, "source");
  const evPorts = getter(MessageEvent.prototype, "ports");
  const ErrorEventC = ErrorEvent;
  let port = null;
  const queue = [];
  const send = (m) => { if (port) post.call(port, m); else queue.push(m); };

  function makeStore(name, init) {
    const map = new Map(Object.entries(init || {}));
    const changed = (key) => send({ type: "storage", name, key, data: Object.fromEntries(map) });
    const store = {
      getItem(k) { k = String(k); return map.has(k) ? map.get(k) : null; },
      setItem(k, v) { map.set(String(k), String(v)); changed(String(k)); },
      removeItem(k) { map.delete(String(k)); changed(String(k)); },
      clear() { map.clear(); changed(null); },
      key(i) { return [...map.keys()][i] ?? null; },
      get length() { return map.size; },
    };
    return { store, map };
  }
  const stores = { localStorage: makeStore("localStorage", cfg.storage), sessionStorage: makeStore("sessionStorage", {}) };
  const shim = {};
  for (const name of Object.keys(stores)) {
    try {
      Object.defineProperty(window, name, { value: stores[name].store, configurable: true, enumerable: true });
      shim[name] = window[name] === stores[name].store ? "defined" : "not visible";
    } catch (e) { shim[name] = "failed: " + e.message; }
  }

  addEL.call(window, "error", (e) => {
    if (e instanceof ErrorEventC) send({ type: "error", message: String(e.message), line: e.lineno });
  }, true);
  addEL.call(window, "unhandledrejection", (e) => send({ type: "rejection", message: String(e.reason && e.reason.message || e.reason) }));
  addEL.call(window, "securitypolicyviolation", (e) => send({ type: "violation", directive: e.effectiveDirective, blocked: e.blockedURI }), true);

  function onRequest(e) {
    const d = evData.call(e) || {};
    const reply = (body) => post.call(port, { type: "reply", id: d.id, ...body });
    if (d.cmd === "ping") return reply({ pong: true });
    if (d.cmd === "read") {
      const out = document.getElementById("out");
      return reply({ out: out ? out.textContent : null, storage: Object.fromEntries(stores.localStorage.map), shim });
    }
    if (d.cmd === "rect") {
      const r = document.querySelector(d.selector).getBoundingClientRect();
      return reply({ rect: { x: r.x, y: r.y, width: r.width, height: r.height } });
    }
    reply({ error: "unknown command" });
  }

  addEL.call(window, "message", (e) => {
    stopImm.call(e); // no App listener ever sees a message sent to this window
    if (port) return;
    const d = evData.call(e);
    const ports = evPorts.call(e);
    if (evSource.call(e) !== P || !d || d.type !== "grumble-init" || d.nonce !== cfg.nonce || !ports[0]) return;
    port = ports[0];
    addEL.call(port, "message", onRequest);
    startPort.call(port);
    post.call(port, { type: "ready", shim });
    for (const m of queue.splice(0)) post.call(port, m);
  }, true);

  if (me) me.remove(); // the App cannot read the nonce from the page
}

function buildSrcdoc(app, { nonce, storage }) {
  const cfg = JSON.stringify({ nonce, storage }).replace(/</g, "\\u003c");
  const inject = `<meta http-equiv="Content-Security-Policy" content="${CSP}">` +
    `<script>(${harness.toString()})(${cfg})<\/script>`;
  return app.replace(/<head(\s[^>]*)?>/i, (m) => m + inject);
}

const frames = new Map();
const strays = [];
let seq = 0;
let ticks = 0;
setInterval(() => { ticks++; }, 50);
window.addEventListener("message", (e) => { strays.push({ data: safe(e.data) }); });

function safe(v) { try { return JSON.parse(JSON.stringify(v)); } catch { return String(v); } }

window.spike = {
  ticks: () => ticks,
  strays: () => strays,
  frameCount: () => document.querySelectorAll("iframe").length,
  secrets() {
    localStorage.setItem("studio-secret", "KEY-123");
    document.cookie = "studio_cookie=COOKIE-456; path=/";
    return { ls: localStorage.getItem("studio-secret"), cookie: document.cookie };
  },
  parentStorage: () => Object.fromEntries(Object.keys(localStorage).map((k) => [k, localStorage.getItem(k)])),

  // Creates a frame and resolves with its id once the harness says "ready", or after timeoutMs.
  load(app, { visible = false, scale = 1, width = 1280, height = 760, storage = {}, timeoutMs = 5000 } = {}) {
    const id = "f" + (++seq);
    const nonce = crypto.randomUUID();
    const iframe = document.createElement("iframe");
    iframe.setAttribute("sandbox", "allow-scripts allow-forms");
    iframe.style.cssText = `width:${width}px;height:${height}px;border:0;display:block;background:#fff`;
    const wrapper = document.createElement("div");
    if (visible) {
      wrapper.style.cssText = `width:${width * scale}px;height:${height * scale}px;overflow:hidden;margin:40px;outline:1px solid #999`;
      const inner = document.createElement("div");
      inner.style.cssText = `width:${width}px;height:${height}px;transform:scale(${scale});transform-origin:0 0`;
      inner.appendChild(iframe);
      wrapper.appendChild(inner);
    } else {
      wrapper.style.cssText = "position:fixed;left:-10000px;top:0";
      wrapper.appendChild(iframe);
    }
    const rec = { iframe, wrapper, port: null, log: [], pending: new Map(), ready: false, loaded: false, next: 0 };
    frames.set(id, rec);
    const ready = new Promise((resolve) => {
      const timer = setTimeout(() => resolve({ id, ready: false, loaded: rec.loaded }), timeoutMs);
      iframe.addEventListener("load", () => {
        rec.loaded = true;
        const ch = new MessageChannel();
        rec.port = ch.port1;
        ch.port1.onmessage = (e) => {
          const m = e.data;
          if (m.type === "reply" && rec.pending.has(m.id)) { rec.pending.get(m.id)(m); rec.pending.delete(m.id); return; }
          rec.log.push(m);
          if (m.type === "ready") { rec.ready = true; clearTimeout(timer); resolve({ id, ready: true, shim: m.shim }); }
        };
        iframe.contentWindow.postMessage({ type: "grumble-init", nonce }, "*", [ch.port2]);
      }, { once: true });
    });
    iframe.srcdoc = buildSrcdoc(app, { nonce, storage });
    (visible ? document.getElementById("stage") : document.body).appendChild(wrapper);
    return ready;
  },

  call(id, msg, timeoutMs = 3000) {
    const rec = frames.get(id);
    if (!rec || !rec.port) return Promise.resolve({ error: "no port" });
    const reqId = ++rec.next;
    return new Promise((resolve) => {
      const timer = setTimeout(() => { rec.pending.delete(reqId); resolve({ timeout: true }); }, timeoutMs);
      rec.pending.set(reqId, (m) => { clearTimeout(timer); resolve(m); });
      rec.port.postMessage({ ...msg, id: reqId });
    });
  },

  log: (id) => frames.get(id)?.log ?? null,

  frameRect(id) {
    const r = frames.get(id).iframe.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  },

  remove(id) {
    const rec = frames.get(id);
    if (!rec) return false;
    rec.port?.close();
    rec.wrapper.remove();
    frames.delete(id);
    return true;
  },
};
