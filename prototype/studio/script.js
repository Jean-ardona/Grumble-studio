// The page object: the current app and its preview. The preview runs in a sandboxed
// frame without scripts, so the page can measure its layout and the app's code cannot
// reach this site.
import { SAMPLE_APP_HTML } from "./sample-app.js";

export class App {
  static page = null;

  constructor() {
    this.html = SAMPLE_APP_HTML;
    this.frame = document.querySelector("#preview");
    this.ready = new Promise((resolve) => this.frame.addEventListener("load", resolve, { once: true }));
    this.frame.srcdoc = this.html;
  }

  // Measures what needs a screen: the smallest clickable target and the page width.
  async measure() {
    await this.ready;
    const doc = this.frame.contentDocument;
    const targets = [...doc.querySelectorAll("button, a, input")].map((el) => {
      const box = el.getBoundingClientRect();
      return { tag: el.tagName.toLowerCase(), width: Math.round(box.width), height: Math.round(box.height) };
    });
    const smallest = targets.reduce((min, t) => Math.min(min, t.width, t.height), Infinity);
    return { targets, smallestTargetPx: Number.isFinite(smallest) ? smallest : null, viewportWidth: doc.documentElement.clientWidth };
  }

  static async sha256(text) {
    const bytes = new TextEncoder().encode(text);
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  }
}

App.page = new App();
