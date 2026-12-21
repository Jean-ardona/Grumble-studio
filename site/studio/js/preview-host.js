// The Preview host: builds the sandboxed document for an App and talks to its harness.
// See design.md "Preview and harness". Every App frame is
//   <iframe sandbox="allow-scripts allow-forms" srcdoc="…">
// with an opaque origin, a Content-Security-Policy that blocks every request, and the
// harness as its first script.

import { harnessScript } from "./harness.js";

/** Settings shared by the visible Preview and the Tester. */
export const PREVIEW = {
  SANDBOX: "allow-scripts allow-forms",
  CSP: "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; "
    + "font-src data:; media-src data: blob:; form-action 'none'; base-uri 'none'",
  TEST_CLOCK: Date.parse("2027-03-15T10:00:00Z"),
  TEST_SEED: 20270315,
  READY_TIMEOUT_MS: 5000,
  REQUEST_TIMEOUT_MS: 5000,
};

/**
 * One App frame and its port. Fires "storage", "error" and "violation" events, whose
 * detail is the harness's message.
 */
export class AppFrame extends EventTarget {
  /**
   * :param iframe: The frame, already given its srcdoc.
   * :param nonce: The nonce the harness expects in the init message.
   * :param readyTimeoutMs: How long to wait for the harness to answer.
   */
  constructor(iframe, nonce, readyTimeoutMs) {
    super();
    this.iframe = iframe;
    this.port = null;
    this.pending = new Map();
    this.nextId = 0;
    this.errors = [];
    this.violations = [];
    this.removed = false;
    this.ready = new Promise((resolve) => {
      const timer = setTimeout(() => resolve({ ok: false, reason: "timed out" }), readyTimeoutMs);
      iframe.addEventListener("load", () => {
        if (this.removed) return;
        const channel = new MessageChannel();
        this.port = channel.port1;
        this.port.onmessage = (e) => {
          const m = e.data || {};
          if (m.type === "ready") {
            clearTimeout(timer);
            resolve({ ok: true });
          } else {
            this.receive(m);
          }
        };
        // The host never listens to window messages: only to this port.
        iframe.contentWindow.postMessage({ type: "grumble-init", nonce }, "*", [channel.port2]);
      }, { once: true });
    });
  }

  receive(m) {
    if (m.type === "reply") {
      const done = this.pending.get(m.id);
      if (done) {
        this.pending.delete(m.id);
        done(m);
      }
      return;
    }
    if (m.type === "error") this.errors.push({ message: String(m.message).slice(0, 300), line: this.appLine(m.line) });
    if (m.type === "violation") this.violations.push({ directive: String(m.directive), blocked: String(m.blocked).slice(0, 200) });
    if (["storage", "error", "violation"].includes(m.type)) {
      this.dispatchEvent(new CustomEvent(m.type, { detail: m }));
    }
  }

  /** Map a line of the srcdoc to the line of the App's own HTML. */
  appLine(line) {
    if (!Number.isInteger(line) || line < 1) return null;
    const { headLine = 0, shift = 0 } = this.lines || {};
    return line > headLine + shift ? line - shift : line;
  }

  /**
   * Ask the harness something.
   *
   * :param cmd: The command name, such as "ping" or "storage".
   * :param args: More fields for the command.
   * :param timeoutMs: How long to wait for the answer.
   * :return: The answer, or {timeout: true}, or {error} when the frame is gone.
   */
  request(cmd, args = {}, timeoutMs = PREVIEW.REQUEST_TIMEOUT_MS) {
    if (this.removed || !this.port) return Promise.resolve({ error: "The app frame is not running." });
    const id = ++this.nextId;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        resolve({ timeout: true });
      }, timeoutMs);
      this.pending.set(id, (m) => {
        clearTimeout(timer);
        resolve(m);
      });
      this.port.postMessage({ ...args, cmd, id });
    });
  }

  /** Remove the frame. A hung App's frame can always be removed (task 1). */
  remove() {
    if (this.removed) return;
    this.removed = true;
    for (const done of this.pending.values()) done({ error: "The app frame was removed." });
    this.pending.clear();
    this.port?.close();
    this.iframe.remove();
  }
}

/**
 * Creates App frames.
 */
export class PreviewHost {
  /**
   * Build the srcdoc for an App: the CSP and the harness go right after <head>.
   *
   * :param html: The App's HTML. The App validator makes sure it has a <head>.
   * :param cfg: The harness settings (nonce, storage, test, seed, clock).
   * :return: The srcdoc text.
   */
  static buildSrcdoc(html, cfg) {
    return PreviewHost.place(html, PreviewHost.inject(cfg)).srcdoc;
  }

  /** :return: The CSP and harness to put after <head>. */
  static inject(cfg) {
    return `<meta http-equiv="Content-Security-Policy" content="${PREVIEW.CSP}">`
      + `<script>${harnessScript(cfg)}<\/script>`;
  }

  /**
   * Put the injected text after <head>, and work out how to map error line numbers back
   * to the App's own lines.
   *
   * :return: {srcdoc, headLine, shift}: errors after line headLine + shift are shift
   *   lines too far down.
   */
  static place(html, inject) {
    const head = /<head(?:\s[^>]*)?>/i;
    const shift = (inject.match(/\n/g) || []).length;
    const m = head.exec(html);
    if (!m) return { srcdoc: inject + html, headLine: 0, shift };
    const at = m.index + m[0].length;
    const headLine = (html.slice(0, at).match(/\n/g) || []).length + 1;
    return { srcdoc: html.slice(0, at) + inject + html.slice(at), headLine, shift };
  }

  /**
   * Create an App frame and add it to the page.
   *
   * :param options.html: The App's HTML.
   * :param options.parent: The element to put the frame in.
   * :param options.storage: What the App's localStorage starts with.
   * :param options.test: True for a test frame: seeded randomness and a fixed clock.
   * :param options.width: Frame width in CSS pixels.
   * :param options.height: Frame height in CSS pixels.
   * :param options.title: The frame's accessible name.
   * :param options.readyTimeoutMs: How long to wait for the harness.
   * :return: The AppFrame. Await frame.ready before sending requests.
   */
  static createFrame({ html, parent, storage = {}, test = false, width, height, title = "Your app", readyTimeoutMs = PREVIEW.READY_TIMEOUT_MS }) {
    const nonce = PreviewHost.nonce();
    const iframe = document.createElement("iframe");
    iframe.setAttribute("sandbox", PREVIEW.SANDBOX);
    iframe.setAttribute("title", title);
    if (width) iframe.style.width = `${width}px`;
    if (height) iframe.style.height = `${height}px`;
    const cfg = { nonce, storage, test, seed: PREVIEW.TEST_SEED, clock: PREVIEW.TEST_CLOCK };
    const placed = PreviewHost.place(html, PreviewHost.inject(cfg));
    iframe.srcdoc = placed.srcdoc;
    const frame = new AppFrame(iframe, nonce, readyTimeoutMs);
    frame.lines = placed;
    parent.appendChild(iframe);
    return frame;
  }

  /** :return: A random nonce. */
  static nonce() {
    return globalThis.crypto?.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2) + String(Date.now());
  }
}
