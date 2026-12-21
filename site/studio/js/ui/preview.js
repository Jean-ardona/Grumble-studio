// The visible Preview: the current App version in a desktop or phone frame, scaled to fit
// its card, with its size, blocked requests, errors and saved data. See design.md
// "Frames" and "The Preview's device frames", and design/mockup.html.

import { PreviewHost } from "../preview-host.js";

/** Real sizes. The App lays out at these sizes; only the drawing is scaled. */
export const DEVICES = {
  desktop: { app: [1280, 760], outer: [1282, 808], label: "1280 × 760", maxHeight: () => 520 },
  phone: { app: [390, 763], outer: [414, 868], label: "390 × 844", maxHeight: () => Math.max(360, Math.min(620, window.innerHeight - 320)) },
};

const SAVE_DELAY_MS = 300;
const ERRORS_SHOWN = 5;

const SKELETON = `
  <div class="card-head">
    <div><h2 id="preview-title">Your app</h2><div class="sub">Running in a sealed sandbox, no network</div></div>
    <div class="right">
      <div class="seg" role="group" aria-label="Preview width">
        <button type="button" data-device="desktop" aria-pressed="true">Desktop</button>
        <button type="button" data-device="phone" aria-pressed="false">Phone</button>
      </div>
    </div>
  </div>
  <div class="stage">
    <p class="stage-empty" hidden>No app yet. The Developer writes it once you confirm the checks.</p>
    <div class="fit">
      <div class="frame desktop">
        <div class="chrome" data-only="desktop" aria-hidden="true">
          <span class="d" style="background:#F04438"></span><span class="d" style="background:#F79009"></span><span class="d" style="background:#12B76A"></span>
          <span class="url"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg><span class="url-text"></span></span>
        </div>
        <div class="status" data-only="phone" aria-hidden="true"><span>9:41</span><span class="island"></span><span class="sys"><svg width="18" height="12" viewBox="0 0 18 12"><rect x="0" y="8" width="3" height="4" rx="1"/><rect x="5" y="5" width="3" height="7" rx="1"/><rect x="10" y="2" width="3" height="10" rx="1" opacity=".3"/><rect x="15" y="0" width="3" height="12" rx="1" opacity=".3"/></svg><svg width="26" height="12" viewBox="0 0 26 12"><rect x=".5" y=".5" width="22" height="11" rx="3" fill="none" stroke="currentColor" opacity=".4"/><rect x="2" y="2" width="12" height="8" rx="1.5"/><rect x="23.5" y="4" width="2" height="4" rx="1" opacity=".4"/></svg></span></div>
        <div class="app-slot"></div>
        <div class="home" data-only="phone" aria-hidden="true"><i></i></div>
      </div>
    </div>
    <span class="scale mono"></span>
  </div>
  <div class="stats">
    <span class="stat">Size <b data-stat="size">–</b> of 60 KB</span>
    <span class="stat">Network requests blocked <b data-stat="network">0</b></span>
    <span class="stat">Errors <b data-stat="errors">0</b></span>
    <span class="stat">Saved data <b data-stat="saved">none</b></span>
  </div>
  <div class="app-errors" role="log" aria-label="Errors from your app" hidden>
    <h3>Errors from your app</h3>
    <ul></ul>
  </div>`;

/**
 * Renders the Preview card into an element and keeps it in step with the Project store.
 */
export class PreviewView {
  /**
   * :param root: The card element, such as <section class="card">.
   * :param store: The ProjectStore.
   */
  constructor(root, store) {
    this.root = root;
    this.store = store;
    this.device = "desktop";
    this.shownVersion = null; // null: follow the current version
    this.frame = null;
    this.frameKey = undefined; // so the first update() always renders
    this.saveTimer = null;

    root.setAttribute("aria-labelledby", "preview-title");
    root.innerHTML = SKELETON;
    this.el = {
      stage: root.querySelector(".stage"),
      empty: root.querySelector(".stage-empty"),
      fit: root.querySelector(".fit"),
      device: root.querySelector(".frame"),
      slot: root.querySelector(".app-slot"),
      url: root.querySelector(".url-text"),
      scale: root.querySelector(".scale"),
      errors: root.querySelector(".app-errors"),
      errorList: root.querySelector(".app-errors ul"),
      stat: Object.fromEntries([...root.querySelectorAll("[data-stat]")].map((b) => [b.dataset.stat, b])),
    };
    for (const button of root.querySelectorAll("[data-device]")) {
      button.addEventListener("click", () => this.setDevice(button.dataset.device));
    }
    store.addEventListener("change", () => this.update());
    new ResizeObserver(() => this.fit()).observe(this.el.stage);
    window.addEventListener("resize", () => this.fit());
    this.update();
  }

  /**
   * Switch between the desktop and phone frames. The App reloads at the new real size.
   *
   * :param device: "desktop" or "phone".
   */
  setDevice(device) {
    if (!Object.hasOwn(DEVICES, device) || device === this.device) return;
    this.device = device;
    this.el.device.classList.toggle("desktop", device === "desktop");
    this.el.device.classList.toggle("phone", device === "phone");
    for (const button of this.root.querySelectorAll("[data-device]")) {
      button.setAttribute("aria-pressed", String(button.dataset.device === device));
    }
    this.frameKey = null;
    this.update();
  }

  /**
   * Show one version instead of the current one, or null to follow the current version.
   *
   * :param n: The version number, or null.
   */
  show(n) {
    this.shownVersion = n;
    this.update();
  }

  /** :return: The version the Preview shows, or null. */
  version() {
    const p = this.store.get();
    if (!p) return null;
    const n = this.shownVersion ?? p.current;
    return p.versions.find((v) => v.n === n) || this.store.currentVersion();
  }

  /** Re-render after a store change. Reloads the App only when its version changes. */
  update() {
    const p = this.store.get();
    const v = this.version();
    const key = v ? `${p.id}:${v.n}:${this.device}` : null;
    if (key !== this.frameKey) {
      this.frameKey = key;
      this.load(v, p);
    }
    this.renderStats(v, p);
    this.fit();
  }

  load(v, p) {
    clearTimeout(this.saveTimer);
    this.frame?.remove();
    this.frame = null;
    this.renderErrors();
    this.el.empty.hidden = !!v;
    this.el.fit.hidden = !v;
    if (!v) return;
    const [width, height] = DEVICES[this.device].app;
    this.el.url.textContent = `app.html · version ${v.n} · sandboxed, no network`;
    const frame = PreviewHost.createFrame({
      html: v.html,
      parent: this.el.slot,
      storage: p.previewData || {},
      width,
      height,
      title: `Your app, version ${v.n}`,
    });
    this.frame = frame;
    frame.addEventListener("storage", (e) => this.queueSave(frame, e.detail.data));
    frame.addEventListener("error", () => { this.renderErrors(); this.renderStats(this.version(), this.store.get()); });
    frame.addEventListener("violation", () => this.renderStats(this.version(), this.store.get()));
  }

  /** Keep what the App saved in the Project, a moment after it stops saving. */
  queueSave(frame, data) {
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      if (frame === this.frame) this.store.setPreviewData(data);
    }, SAVE_DELAY_MS);
  }

  renderStats(v, p) {
    const s = this.el.stat;
    s.size.textContent = v ? `${(v.bytes / 1024).toFixed(1)} KB` : "–";
    s.network.textContent = String(this.frame ? this.frame.violations.length : 0);
    s.errors.textContent = String(this.frame ? this.frame.errors.length : 0);
    const saved = p && p.previewData ? JSON.stringify(p.previewData) : "{}";
    const bytes = new TextEncoder().encode(saved).length;
    s.saved.textContent = saved === "{}" ? "none" : bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`;
  }

  renderErrors() {
    const errors = this.frame ? this.frame.errors : [];
    this.el.errors.hidden = errors.length === 0;
    const items = errors.slice(-ERRORS_SHOWN).map((e) => {
      const li = document.createElement("li");
      li.className = "mono";
      li.textContent = e.line ? `Line ${e.line}: ${e.message}` : e.message;
      return li;
    });
    this.el.errorList.replaceChildren(...items);
  }

  /** Scale the device to fit the card's width and a maximum height, never above 1. */
  fit() {
    const stage = this.el.stage;
    if (!stage.offsetWidth || this.el.fit.hidden) return;
    const device = DEVICES[this.device];
    const [w, h] = device.outer;
    const styles = getComputedStyle(stage);
    const room = stage.clientWidth - parseFloat(styles.paddingLeft) - parseFloat(styles.paddingRight);
    const s = Math.min(1, room / w, device.maxHeight() / h);
    this.scale = s;
    this.el.device.style.transform = `scale(${s})`;
    this.el.fit.style.width = `${w * s}px`;
    this.el.fit.style.height = `${h * s}px`;
    const label = device.label;
    this.el.scale.textContent = `${label} · shown at ${Math.round(s * 100)}%`;
  }
}
