// The harness: the first script in every App frame. See design.md "Preview and harness" and
// the results of task 1 under "A hung App".
//
// harness() is never called in the Studio's page. PreviewHost puts its source text into
// the App's srcdoc, so it runs inside the sandboxed frame, before any App script.

/**
 * Runs inside the App frame. Keeps its own references to everything it uses before the
 * App can change them, gives the App an in-memory localStorage and sessionStorage, reports
 * errors and blocked requests, and answers the host on one MessagePort.
 *
 * :param cfg.nonce: The host's secret for this frame; only an init message with it counts.
 * :param cfg.storage: The localStorage data the App starts with, names to text.
 * :param cfg.test: True in test frames: seeded Math.random and a fixed clock.
 * :param cfg.seed: The Math.random seed in test frames.
 * :param cfg.clock: The time, in ms since 1970, at which a test frame's clock starts.
 */
export function harness(cfg) {
  "use strict";
  const me = document.currentScript;
  const parentWindow = window.parent;
  const addEL = EventTarget.prototype.addEventListener;
  const post = MessagePort.prototype.postMessage;
  const startPort = MessagePort.prototype.start;
  const stopImmediate = Event.prototype.stopImmediatePropagation;
  const getter = (proto, key) => Object.getOwnPropertyDescriptor(proto, key).get;
  const evData = getter(MessageEvent.prototype, "data");
  const evSource = getter(MessageEvent.prototype, "source");
  const evPorts = getter(MessageEvent.prototype, "ports");
  const ErrorEventC = ErrorEvent;
  const RealDate = Date;
  const realNow = Date.now;
  const fromEntries = Object.fromEntries;
  const entries = Object.entries;
  const MapC = Map;
  const StringC = String;
  const setTimeoutC = setTimeout;

  let port = null;
  const queue = [];
  const send = (message) => {
    if (port) post.call(port, message);
    else if (queue.length < 200) queue.push(message);
  };

  // In-memory storage. An opaque origin has no localStorage of its own.
  function makeStore(name, initial) {
    const map = new MapC(entries(initial || {}));
    let pending = false;
    const changed = () => {
      // One report per task, so an App that saves on every keystroke sends one message.
      if (pending || name !== "localStorage") return;
      pending = true;
      setTimeoutC(() => { pending = false; send({ type: "storage", data: fromEntries(map) }); }, 0);
    };
    const store = {
      getItem(k) { k = StringC(k); return map.has(k) ? map.get(k) : null; },
      setItem(k, v) { map.set(StringC(k), StringC(v)); changed(); },
      removeItem(k) { map.delete(StringC(k)); changed(); },
      clear() { map.clear(); changed(); },
      key(i) { return [...map.keys()][i] ?? null; },
      get length() { return map.size; },
    };
    return { store, map };
  }
  const stores = {
    localStorage: makeStore("localStorage", cfg.storage),
    sessionStorage: makeStore("sessionStorage", {}),
  };
  for (const name of ["localStorage", "sessionStorage"]) {
    Object.defineProperty(window, name, { value: stores[name].store, configurable: true, enumerable: true });
  }

  // Repeatable test runs: seeded randomness and a clock that starts at a fixed time.
  if (cfg.test) {
    let seed = (cfg.seed >>> 0) || 1;
    const random = () => {
      seed = (seed + 0x6D2B79F5) >>> 0;
      let t = seed;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    Object.defineProperty(Math, "random", { value: random, configurable: true, writable: true });
    if (window.crypto && typeof crypto.randomUUID === "function") {
      const hex = () => Math.floor(random() * 16).toString(16);
      const uuid = () => "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => (c === "x" ? hex() : "89ab"[Math.floor(random() * 4)]));
      Object.defineProperty(crypto, "randomUUID", { value: uuid, configurable: true, writable: true });
    }
    const offset = cfg.clock - realNow();
    const now = () => realNow() + offset;
    function FixedDate(...args) {
      if (!new.target) return new RealDate(now()).toString();
      return args.length ? new RealDate(...args) : new RealDate(now());
    }
    FixedDate.prototype = RealDate.prototype;
    FixedDate.now = now;
    FixedDate.parse = RealDate.parse;
    FixedDate.UTC = RealDate.UTC;
    Object.defineProperty(window, "Date", { value: FixedDate, configurable: true, writable: true });
  }

  // What went wrong, for the host.
  addEL.call(window, "error", (e) => {
    if (e instanceof ErrorEventC) send({ type: "error", message: StringC(e.message), line: e.lineno || null });
  }, true);
  addEL.call(window, "unhandledrejection", (e) => {
    const reason = e.reason;
    send({ type: "error", message: "Unhandled rejection: " + StringC(reason && reason.message || reason), line: null });
  });
  addEL.call(window, "securitypolicyviolation", (e) => {
    send({ type: "violation", directive: StringC(e.effectiveDirective), blocked: StringC(e.blockedURI) });
  }, true);

  // Commands the host may send.
  const commands = {
    ping: () => ({ pong: true }),
    storage: () => ({ data: fromEntries(stores.localStorage.map) }),
  };

  // ---- Running checks (the Tester, task 7). See design.md "Check vocabulary". ----
  // DOM functions are kept from before the App runs, so an App cannot change them.
  const doc = document;
  const qsa = Document.prototype.querySelectorAll;
  const elQsa = Element.prototype.querySelectorAll;
  const getAttr = Element.prototype.getAttribute;
  const hasAttr = Element.prototype.hasAttribute;
  const rects = Element.prototype.getClientRects;
  const bounds = Element.prototype.getBoundingClientRect;
  const style = getComputedStyle;
  const innerTextGet = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "innerText").get;
  const textContentGet = Object.getOwnPropertyDescriptor(Node.prototype, "textContent").get;
  const childrenGet = Object.getOwnPropertyDescriptor(Element.prototype, "children").get;
  const labelsGet = (proto) => (Object.getOwnPropertyDescriptor(proto, "labels") || {}).get;
  const setValue = {
    INPUT: Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set,
    TEXTAREA: Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set,
    SELECT: Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set,
  };
  const labelsOf = {
    INPUT: labelsGet(HTMLInputElement.prototype),
    TEXTAREA: labelsGet(HTMLTextAreaElement.prototype),
    SELECT: labelsGet(HTMLSelectElement.prototype),
    BUTTON: labelsGet(HTMLButtonElement.prototype),
  };
  const focusFn = HTMLElement.prototype.focus;
  const clickFn = HTMLElement.prototype.click;
  const dispatch = EventTarget.prototype.dispatchEvent;
  const requestSubmit = HTMLFormElement.prototype.requestSubmit;
  const EventC = Event, InputEventC = InputEvent, KeyboardEventC = KeyboardEvent, MouseEventC = MouseEvent;
  const defineProperty = Object.defineProperty;
  const ArrayFrom = Array.from;

  const norm = (s) => StringC(s ?? "").replace(/\s+/g, " ").trim();
  const low = (s) => norm(s).toLowerCase();
  const TEXT_TYPES = ["", "text", "email", "search", "tel", "url", "password", "number"];
  const ROLE_SELECTORS = {
    button: "button, input[type=button], input[type=submit], input[type=reset], input[type=image], [role=button]",
    link: "a[href], [role=link]",
    checkbox: "input[type=checkbox], [role=checkbox], [role=switch]",
    textbox: "textarea, [role=textbox], [contenteditable], input",
  };

  const all = (selector) => ArrayFrom(qsa.call(doc, selector));
  const rendered = (el) => rects.call(el).length > 0 && style(el).visibility !== "hidden";
  const tag = (el) => el.tagName;
  const isTextField = (el) => (tag(el) === "INPUT" && TEXT_TYPES.includes((getAttr.call(el, "type") || "").toLowerCase()))
    || tag(el) === "TEXTAREA" || getAttr.call(el, "role") === "textbox"
    || (hasAttr.call(el, "contenteditable") && getAttr.call(el, "contenteditable") !== "false");
  const textOf = (el) => norm(innerTextGet.call(el));
  const byIds = (ids) => norm(ids.split(/\s+/).map((id) => { const x = doc.getElementById(id); return x ? textContentGet.call(x) : ""; }).join(" "));
  const labelText = (el) => {
    const get = labelsOf[tag(el)];
    const labels = get ? get.call(el) : null;
    return labels && labels.length ? norm(ArrayFrom(labels).map((l) => textContentGet.call(l)).join(" ")) : "";
  };

  // The accessible name, simplified: aria-label, aria-labelledby, then content for
  // buttons and links, labels and placeholder for fields, then title.
  function accessibleName(el) {
    const aria = getAttr.call(el, "aria-label");
    if (aria && norm(aria)) return norm(aria);
    const by = getAttr.call(el, "aria-labelledby");
    if (by && byIds(by)) return byIds(by);
    if (tag(el) === "INPUT") {
      const type = (getAttr.call(el, "type") || "").toLowerCase();
      if (["button", "submit", "reset"].includes(type)) return norm(el.value) || (type === "submit" ? "Submit" : type === "reset" ? "Reset" : "");
      if (type === "image") return norm(getAttr.call(el, "alt"));
    }
    if (["INPUT", "TEXTAREA", "SELECT"].includes(tag(el)) || isTextField(el)) {
      return labelText(el) || norm(getAttr.call(el, "placeholder")) || norm(getAttr.call(el, "title"));
    }
    return textOf(el) || labelText(el) || norm(getAttr.call(el, "title"));
  }

  // Smallest rendered elements whose visible text contains the text, in document order.
  function smallestWithText(el, text, out) {
    const kids = ArrayFrom(childrenGet.call(el)).filter((k) => !["SCRIPT", "STYLE", "TEMPLATE"].includes(tag(k)) && low(innerTextGet.call(k)).includes(text));
    if (!kids.length) out.push(el);
    else for (const k of kids) smallestWithText(k, text, out);
    return out;
  }

  // Elements a target matches, in document order. A testid is a hook in the code, so it
  // matches hidden elements too; the other kinds find what a person can see.
  function find(target) {
    if ("testid" in target) return all(`[data-testid="${StringC(target.testid).replace(/["\\]/g, "\\$&")}"]`);
    if ("role" in target) {
      const want = low(target.name);
      return all(ROLE_SELECTORS[target.role] || "x-none")
        .filter((el) => target.role !== "textbox" || isTextField(el))
        .filter((el) => rendered(el) && low(accessibleName(el)) === want);
    }
    if ("label" in target) {
      const want = low(target.label);
      return all("input:not([type=hidden]), textarea, select")
        .filter((el) => rendered(el) && [labelText(el), getAttr.call(el, "aria-label"), getAttr.call(el, "aria-labelledby") ? byIds(getAttr.call(el, "aria-labelledby")) : "", getAttr.call(el, "placeholder")]
          .some((t) => t && low(t) === want));
    }
    const want = low(target.text);
    if (!want || !doc.body || !low(innerTextGet.call(doc.body)).includes(want)) return [];
    return smallestWithText(doc.body, want, []).filter(rendered);
  }

  function isVisible(el) {
    if (!rendered(el)) return false;
    const r = bounds.call(el);
    const s = style(el);
    return r.width > 0 && r.height > 0 && s.opacity !== "0" && s.display !== "none";
  }

  function checkedOf(el) {
    if (tag(el) === "INPUT") return !!el.checked;
    return getAttr.call(el, "aria-checked") === "true";
  }

  const fire = (el, event) => dispatch.call(el, event);
  const KEYS = { Enter: ["Enter", "Enter", 13], Escape: ["Escape", "Escape", 27], Tab: ["Tab", "Tab", 9], Space: [" ", "Space", 32] };

  function key(el, name) {
    const [k, code, keyCode] = KEYS[name];
    const make = (type) => {
      const e = new KeyboardEventC(type, { key: k, code, bubbles: true, cancelable: true });
      defineProperty(e, "keyCode", { get: () => keyCode });
      defineProperty(e, "which", { get: () => keyCode });
      return e;
    };
    const notPrevented = fire(el, make("keydown"));
    if (name === "Enter" || name === "Space") fire(el, make("keypress"));
    fire(el, make("keyup"));
    if (!notPrevented) return;
    // What a browser does by default.
    if (name === "Enter" && tag(el) === "INPUT" && el.form && isTextField(el)) requestSubmit.call(el.form);
    else if (name === "Enter" && (tag(el) === "BUTTON" || tag(el) === "A")) clickFn.call(el);
    else if (name === "Space" && (tag(el) === "BUTTON" || (tag(el) === "INPUT" && ["checkbox", "radio", "button", "submit"].includes(el.type)))) clickFn.call(el);
  }

  function click(el) {
    const opts = { bubbles: true, cancelable: true, view: window };
    fire(el, new MouseEventC("mousedown", opts));
    try { focusFn.call(el); } catch {}
    fire(el, new MouseEventC("mouseup", opts));
    clickFn.call(el);
  }

  commands.step = ({ step }) => {
    const el = find(step.target)[0];
    if (!el) return { ok: false, code: "none" };
    if (step.do === "click") { click(el); return { ok: true }; }
    if (step.do === "press") { try { focusFn.call(el); } catch {} key(el, step.key); return { ok: true }; }
    if (step.do === "type") {
      if (!isTextField(el)) return { ok: false, code: "not-field" };
      focusFn.call(el);
      if (setValue[tag(el)]) setValue[tag(el)].call(el, step.text);
      else el.textContent = step.text;
      fire(el, new InputEventC("input", { bubbles: true, inputType: "insertText", data: step.text }));
      fire(el, new EventC("change", { bubbles: true }));
      return { ok: true };
    }
    if (step.do === "select") {
      if (tag(el) !== "SELECT") return { ok: false, code: "not-select" };
      const options = ArrayFrom(el.options);
      const option = options.find((o) => o.value === step.value) || options.find((o) => low(o.text) === low(step.value));
      if (!option) return { ok: false, code: "no-option", options: options.map((o) => norm(o.text)).slice(0, 10) };
      focusFn.call(el);
      setValue.SELECT.call(el, option.value);
      fire(el, new EventC("input", { bubbles: true }));
      fire(el, new EventC("change", { bubbles: true }));
      return { ok: true };
    }
    if (step.do === "setChecked") {
      const box = (tag(el) === "INPUT" && ["checkbox", "radio"].includes(el.type)) || ["checkbox", "switch"].includes(getAttr.call(el, "role"));
      if (!box) return { ok: false, code: "not-checkbox" };
      if (checkedOf(el) !== step.checked) click(el);
      return { ok: true };
    }
    return { ok: false, code: "unknown" };
  };

  commands.inspect = ({ targets }) => ({
    results: targets.map((target) => {
      const found = find(target);
      const first = found[0];
      return {
        count: found.length,
        first: first ? {
          text: textOf(first).slice(0, 300),
          value: "value" in first ? StringC(first.value).slice(0, 300) : null,
          checked: checkedOf(first),
          visible: isVisible(first),
        } : null,
      };
    }),
  });

  commands.measure = () => {
    const body = doc.body;
    const root = doc.documentElement;
    let content = false;
    if (body) {
      content = !!textOf(body);
      if (!content) {
        for (const el of ArrayFrom(elQsa.call(body, "*"))) {
          const r = bounds.call(el);
          if (r.width > 0 && r.height > 0 && rendered(el)) { content = true; break; }
        }
      }
    }
    return {
      content,
      scrollWidth: Math.max(root.scrollWidth, body ? body.scrollWidth : 0),
      clientWidth: root.clientWidth,
    };
  };

  function onRequest(e) {
    const d = evData.call(e) || {};
    const command = commands[d.cmd];
    let reply;
    try {
      reply = command ? command(d) : { error: "unknown command " + StringC(d.cmd) };
    } catch (error) {
      reply = { error: StringC(error && error.message || error) };
    }
    post.call(port, { type: "reply", id: d.id, ...reply });
  }

  // The host's init message: from the parent window, with the nonce, carrying the port.
  // No App listener ever sees a message sent to this window.
  addEL.call(window, "message", (e) => {
    stopImmediate.call(e);
    if (port) return;
    const d = evData.call(e);
    const ports = evPorts.call(e);
    if (evSource.call(e) !== parentWindow || !d || d.type !== "grumble-init" || d.nonce !== cfg.nonce || !ports[0]) return;
    port = ports[0];
    addEL.call(port, "message", onRequest);
    startPort.call(port);
    post.call(port, { type: "ready" });
    for (const message of queue.splice(0)) post.call(port, message);
  }, true);

  // The App cannot read the nonce from the page.
  if (me) me.remove();
}

/**
 * The harness as a <script> element's text, with its settings.
 *
 * :param cfg: The settings harness() takes.
 * :return: Script source to put in a <script> element.
 */
export function harnessScript(cfg) {
  const json = JSON.stringify(cfg).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
  return `(${harness.toString()})(${json});`;
}
