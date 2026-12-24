// Before and after: the first version and the current one side by side, drawn from one
// audio clock, each with its verdict and number of complaints (requirement 10.2).

import { Layout } from "../layout.js";
import { Renderer } from "../renderer.js";
import { clock } from "./start.js";
import { reviewText } from "./versions.js";

const PLAY = "M8 5v14l11-7z";
const PAUSE = "M6 5h4v14H6zM14 5h4v14h-4z";

/**
 * Plays two versions together.
 */
export class Compare {
  static CANVAS_SCALE = 0.35;

  /**
   * :param store: The ProjectStore.
   * :param getAudio: A function returning {url} for the Project's audio, or null.
   */
  constructor(store, getAudio) {
    this.store = store;
    this.getAudio = getAudio;
    this.audio = new Audio();
    this.audio.preload = "auto";
    this.key = null;
    this.frameRequest = 0;
    this.fontsReady = Renderer.ready().catch(() => {});
    this.root = document.createElement("section");
    this.root.className = "compare-card";
    this.root.setAttribute("aria-label", "Before and after");
    this.root.innerHTML = `
      <h2>Before and after</h2>
      <div class="cmp-pair">
        <figure><canvas id="cmp-a" aria-label="First version"></canvas><figcaption id="cmp-a-cap"></figcaption></figure>
        <figure><canvas id="cmp-b" aria-label="Current version"></canvas><figcaption id="cmp-b-cap"></figcaption></figure>
      </div>
      <div class="player-bar">
        <button class="icon-btn" type="button" id="cmp-toggle" aria-label="Play both">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path id="cmp-icon" d="${PLAY}"/></svg>
        </button>
        <input type="range" id="cmp-seek" min="0" max="1" step="0.01" value="0" aria-label="Seek both">
        <span class="mono" id="cmp-time">0:00 / 0:00</span>
      </div>`;
    document.querySelector("#stage").after(this.root);
    const $ = (s) => this.root.querySelector(s);
    this.el = {
      a: $("#cmp-a"), b: $("#cmp-b"), capA: $("#cmp-a-cap"), capB: $("#cmp-b-cap"),
      toggle: $("#cmp-toggle"), icon: $("#cmp-icon"), seek: $("#cmp-seek"), time: $("#cmp-time"),
    };
    this.el.toggle.addEventListener("click", () => this.toggle());
    this.el.seek.addEventListener("input", () => { this.audio.currentTime = Number(this.el.seek.value); this.sync(); });
    for (const type of ["play", "pause", "ended", "loadedmetadata"]) this.audio.addEventListener(type, () => this.sync());
    store.addEventListener("change", () => this.render());
    this.render();
  }

  render() {
    const p = this.store.get();
    const first = p?.versions[0];
    const now = this.store.currentVersion();
    const show = !!p && !!p.transcript && !!first && !!now && now.n !== first.n;
    this.root.hidden = !show;
    if (!show) {
      this.audio.pause();
      this.key = null;
      return;
    }
    const audio = this.getAudio();
    this.first = first;
    this.now = now;
    this.p = p;
    this.el.capA.textContent = `Before: version ${first.n}, ${reviewText(first)}`;
    this.el.capB.textContent = `After: version ${now.n}, ${reviewText(now)}`;
    const key = `${p.id}:${first.n}:${now.n}:${p.format}:${audio?.url ?? ""}`;
    if (key !== this.key) {
      this.audio.pause();
      this.key = key;
      this.frame = Layout.frame(p.format);
      for (const c of [this.el.a, this.el.b]) {
        c.width = Math.round(this.frame.w * Compare.CANVAS_SCALE);
        c.height = Math.round(this.frame.h * Compare.CANVAS_SCALE);
        c.className = p.format;
      }
      this.audio.src = audio?.url || "";
      this.audio.currentTime = 0;
    }
    this.el.toggle.disabled = !audio;
    this.sync();
  }

  get duration() {
    const d = this.audio.duration;
    return Number.isFinite(d) && d > 0 ? d : this.p?.audio.seconds || 0;
  }

  toggle() {
    if (!this.audio.src) return;
    if (this.audio.paused) {
      if (this.audio.ended) this.audio.currentTime = 0;
      this.audio.play().catch(() => this.sync());
    } else {
      this.audio.pause();
    }
  }

  sync() {
    const playing = !this.audio.paused && !this.audio.ended;
    this.el.icon.setAttribute("d", playing ? PAUSE : PLAY);
    this.el.toggle.setAttribute("aria-label", playing ? "Pause both" : "Play both");
    this.paint();
    cancelAnimationFrame(this.frameRequest);
    if (playing) this.frameRequest = requestAnimationFrame(() => this.sync());
  }

  async paint() {
    if (this.root.hidden || !this.p?.transcript) return;
    const t = this.audio.currentTime || 0;
    const d = this.duration;
    this.el.seek.max = String(d || 1);
    if (document.activeElement !== this.el.seek || !this.audio.paused) this.el.seek.value = String(t);
    this.el.time.textContent = `${clock(t)} / ${clock(d)}`;
    await this.fontsReady;
    for (const [canvas, version] of [[this.el.a, this.first], [this.el.b, this.now]]) {
      try {
        Renderer.drawFrame(canvas.getContext("2d"), version.plan, this.p.transcript, t, this.frame);
      } catch (error) {
        console.error("Drawing failed", error);
      }
    }
  }
}
