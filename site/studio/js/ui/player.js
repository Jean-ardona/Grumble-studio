// The player on the stage: draws the current version with the Renderer, in time with the
// audio. The audio element is the clock: each animation frame reads `currentTime` and
// draws. Play, pause, seek, and the current word under the frame. See requirement 5.

import { Layout } from "../layout.js";
import { Renderer } from "../renderer.js";
import { clock } from "./start.js";

const MARKUP = `
  <div class="device vertical" id="player-device">
    <canvas id="player-canvas" aria-label="Video preview"></canvas>
  </div>
  <div class="player-bar">
    <button class="icon-btn" type="button" id="player-toggle" aria-label="Play">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path id="player-icon" d="M8 5v14l11-7z"/></svg>
    </button>
    <input type="range" id="player-seek" min="0" max="1" step="0.01" value="0" aria-label="Seek">
    <span class="mono" id="player-time">0:00 / 0:00</span>
  </div>
  <p class="player-word" id="player-word" aria-label="Current word"></p>`;

const PLAY = "M8 5v14l11-7z";
const PAUSE = "M6 5h4v14H6zM14 5h4v14h-4z";

/**
 * Plays one version of the video on a canvas.
 */
export class Player {
  /** The canvas is this many times smaller than the frame. */
  static CANVAS_SCALE = 0.5;

  /**
   * :param root: The element to draw the player into.
   */
  constructor(root) {
    this.root = root;
    root.innerHTML = MARKUP;
    const $ = (s) => root.querySelector(s);
    this.el = {
      device: $("#player-device"), canvas: $("#player-canvas"), toggle: $("#player-toggle"), icon: $("#player-icon"),
      seek: $("#player-seek"), time: $("#player-time"), word: $("#player-word"),
    };
    this.ctx = this.el.canvas.getContext("2d");
    this.audio = new Audio();
    this.audio.preload = "auto";
    this.key = null;
    this.plan = null;
    this.transcript = null;
    this.frame = Layout.frame("vertical");
    this.frameRequest = 0;
    this.fontsReady = Renderer.ready().catch(() => {});

    this.el.toggle.addEventListener("click", () => this.toggle());
    this.el.canvas.addEventListener("click", () => this.toggle());
    this.el.seek.addEventListener("input", () => this.seekTo(Number(this.el.seek.value)));
    this.audio.addEventListener("play", () => this.sync());
    this.audio.addEventListener("pause", () => this.sync());
    this.audio.addEventListener("ended", () => this.sync());
    this.audio.addEventListener("loadedmetadata", () => this.sync());
  }

  /**
   * Show a version. Playing continues when only the transcript text changed.
   *
   * :param source: {key, plan, transcript, format, audioUrl, seconds}, or null to clear.
   *   `key` changes when the version, format or audio changes.
   */
  load(source) {
    if (!source) {
      this.audio.pause();
      this.key = null;
      return;
    }
    this.transcript = source.transcript;
    this.seconds = source.seconds;
    if (source.key !== this.key) {
      this.audio.pause();
      this.key = source.key;
      this.plan = source.plan;
      this.frame = Layout.frame(source.format);
      this.el.device.className = `device ${this.frame.format}`;
      this.el.canvas.width = Math.round(this.frame.w * Player.CANVAS_SCALE);
      this.el.canvas.height = Math.round(this.frame.h * Player.CANVAS_SCALE);
      this.audio.src = source.audioUrl || "";
      this.audio.currentTime = 0;
    }
    this.el.toggle.disabled = !source.audioUrl;
    this.sync();
  }

  get duration() {
    const d = this.audio.duration;
    return Number.isFinite(d) && d > 0 ? d : this.seconds || 0;
  }

  toggle() {
    if (!this.plan || !this.audio.src) return;
    if (this.audio.paused) {
      if (this.audio.ended) this.audio.currentTime = 0;
      this.audio.play().catch(() => this.sync());
    } else {
      this.audio.pause();
    }
  }

  seekTo(t) {
    this.audio.currentTime = Math.min(Math.max(0, t), this.duration);
    this.sync();
  }

  /** Update the controls, draw the frame, and keep drawing while the audio plays. */
  sync() {
    const playing = !this.audio.paused && !this.audio.ended;
    this.el.icon.setAttribute("d", playing ? PAUSE : PLAY);
    this.el.toggle.setAttribute("aria-label", playing ? "Pause" : "Play");
    this.paint();
    cancelAnimationFrame(this.frameRequest);
    if (playing) this.frameRequest = requestAnimationFrame(() => this.sync());
  }

  /** Draw the frame for the audio's time, and update the seek bar and the word. */
  async paint() {
    if (!this.plan || !this.transcript) return;
    const t = this.audio.currentTime || 0;
    const d = this.duration;
    this.el.seek.max = String(d || 1);
    if (document.activeElement !== this.el.seek || !this.audio.paused) this.el.seek.value = String(t);
    this.el.time.textContent = `${clock(t)} / ${clock(d)}`;
    const i = Renderer.currentWord(this.transcript, t);
    this.el.word.textContent = i < 0 ? "" : this.transcript.words[i].text;
    await this.fontsReady;
    try {
      Renderer.drawFrame(this.ctx, this.plan, this.transcript, t, this.frame);
    } catch (error) {
      this.el.word.textContent = "This version could not be drawn.";
      console.error("Drawing failed", error);
    }
  }
}
