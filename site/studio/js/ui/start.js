// The Start screen: the visitor's audio, what the video is about, and its format. The
// audio never leaves the browser; here it is only checked (type, size, length) and played
// back. See .kiro/specs/voice-to-video/requirements.md, requirement 1.

import { ProjectStore } from "../project-store.js";

export const AUDIO_MIN_SECONDS = 5;
export const AUDIO_MAX_SECONDS = 180;
export const AUDIO_MAX_BYTES = 50 * 1024 * 1024;
const AUDIO_NAME = /\.(mp3|wav|m4a|ogg|oga|webm|aac|flac)$/i;

/** :return: Seconds as m:ss. */
export function clock(seconds) {
  const s = Math.round(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/**
 * Runs the Start screen.
 */
export class StartView {
  /**
   * :param store: The ProjectStore.
   * :param onStart: Called with {brief, format, audio: {file, name, seconds, url}}; returns
   *   {ok: true} or {ok: false, reason}.
   */
  constructor(store, onStart) {
    this.store = store;
    this.onStart = onStart;
    this.audio = null;
    this.format = "vertical";
    const $ = (s) => document.querySelector(s);
    this.el = {
      form: $("#idea-form"), idea: $("#idea"), count: $("#idea-count"), ideaError: $("#idea-error"),
      drop: $("#drop"), file: $("#audio-file"), ready: $("#audio-ready"), name: $("#audio-name"),
      length: $("#audio-length"), player: $("#audio-player"), remove: $("#audio-remove"), audioError: $("#audio-error"),
      dialog: $("#replace-dialog"),
    };
    const { el } = this;
    el.idea.maxLength = ProjectStore.BRIEF_MAX;
    el.idea.addEventListener("input", () => this.updateCount());
    el.idea.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        el.form.requestSubmit();
      }
    });
    for (const b of document.querySelectorAll(".examples [data-idea]")) {
      b.addEventListener("click", () => {
        el.idea.value = b.dataset.idea;
        this.updateCount();
        el.idea.focus();
      });
    }
    for (const b of document.querySelectorAll("[data-format]")) {
      b.addEventListener("click", () => this.setFormat(b.dataset.format));
    }
    el.file.addEventListener("change", () => this.accept(el.file.files[0]));
    for (const type of ["dragenter", "dragover"]) {
      el.drop.addEventListener(type, (e) => { e.preventDefault(); el.drop.classList.add("over"); });
    }
    for (const type of ["dragleave", "drop"]) {
      el.drop.addEventListener(type, (e) => { e.preventDefault(); el.drop.classList.remove("over"); });
    }
    el.drop.addEventListener("drop", (e) => this.accept(e.dataTransfer?.files?.[0]));
    el.remove.addEventListener("click", () => this.clearAudio());
    el.form.addEventListener("submit", (e) => {
      e.preventDefault();
      this.submit();
    });
    this.updateCount();
  }

  setFormat(format) {
    this.format = format;
    for (const b of document.querySelectorAll("[data-format]")) {
      b.setAttribute("aria-pressed", String(b.dataset.format === format));
    }
  }

  updateCount() {
    const { el } = this;
    el.count.textContent = `${el.idea.value.length} / ${ProjectStore.BRIEF_MAX}`;
    if (el.idea.value.trim().length >= ProjectStore.BRIEF_MIN) this.showIdeaError("");
  }

  showIdeaError(text) {
    this.el.ideaError.textContent = text;
    this.el.ideaError.hidden = !text;
    this.el.idea.setAttribute("aria-invalid", String(!!text));
  }

  showAudioError(text) {
    this.el.audioError.textContent = text;
    this.el.audioError.hidden = !text;
  }

  /**
   * Check a chosen file and, when it is usable, show it with a player.
   *
   * :param file: The File, or undefined.
   */
  async accept(file) {
    if (!file) return;
    this.showAudioError("");
    if (!(file.type.startsWith("audio/") || AUDIO_NAME.test(file.name))) {
      return this.showAudioError("That is not an audio file. Try MP3, WAV, M4A or OGG.");
    }
    if (file.size > AUDIO_MAX_BYTES) {
      return this.showAudioError(`That file is ${(file.size / 1048576).toFixed(0)} MB. The limit is ${AUDIO_MAX_BYTES / 1048576} MB.`);
    }
    const url = URL.createObjectURL(file);
    const seconds = await StartView.duration(file, url);
    if (seconds === null) {
      URL.revokeObjectURL(url);
      return this.showAudioError("This browser cannot read that file. Try an MP3, WAV or M4A.");
    }
    if (seconds < AUDIO_MIN_SECONDS || seconds > AUDIO_MAX_SECONDS) {
      URL.revokeObjectURL(url);
      return this.showAudioError(`Your audio is ${clock(seconds)}. It must be between ${clock(AUDIO_MIN_SECONDS)} and ${clock(AUDIO_MAX_SECONDS)}.`);
    }
    this.clearAudio();
    this.audio = { file, name: file.name, seconds, url };
    this.el.name.textContent = file.name;
    this.el.length.textContent = clock(seconds);
    this.el.player.src = url;
    this.el.ready.hidden = false;
    this.el.drop.hidden = true;
  }

  /**
   * :return: The audio's length in seconds, or null when the browser cannot read it.
   */
  static duration(file, url) {
    const fromMetadata = new Promise((resolve) => {
      const a = new Audio();
      a.preload = "metadata";
      a.onloadedmetadata = () => resolve(Number.isFinite(a.duration) ? a.duration : undefined);
      a.onerror = () => resolve(null);
      a.src = url;
    });
    // A recording made by a browser can report an unknown length: decode it instead.
    return fromMetadata.then(async (seconds) => {
      if (seconds !== undefined) return seconds;
      try {
        const ctx = new (window.AudioContext || window.webkitAudioContext)();
        const buffer = await ctx.decodeAudioData(await file.arrayBuffer());
        ctx.close();
        return buffer.duration;
      } catch {
        return null;
      }
    });
  }

  /** Forget the audio shown in the form. The URL stays valid: the Workspace may use it. */
  resetForm() {
    this.audio = null;
    this.el.player.removeAttribute("src");
    this.el.ready.hidden = true;
    this.el.drop.hidden = false;
    this.el.file.value = "";
    this.el.idea.value = "";
    this.updateCount();
  }

  clearAudio() {
    if (this.audio) URL.revokeObjectURL(this.audio.url);
    this.audio = null;
    this.el.player.removeAttribute("src");
    this.el.ready.hidden = true;
    this.el.drop.hidden = false;
    this.el.file.value = "";
  }

  async submit() {
    const text = this.el.idea.value.trim();
    if (!this.audio) {
      this.showAudioError("Add your audio first: drop a recording here.");
      this.el.drop.focus?.();
      return;
    }
    if (text.length < ProjectStore.BRIEF_MIN) {
      this.showIdeaError(`Tell the team a little more: at least ${ProjectStore.BRIEF_MIN} characters.`);
      this.el.idea.focus();
      return;
    }
    const current = this.store.get();
    if (current && !(await this.confirmReplace(current))) return;
    const result = await this.onStart({ brief: text, format: this.format, audio: this.audio });
    if (!result.ok) {
      this.showIdeaError(result.reason);
      return;
    }
    this.resetForm();
  }

  /**
   * Ask before a new video deletes the current Project.
   *
   * :param p: The current Project.
   * :return: True when the visitor chose to replace it.
   */
  confirmReplace(p) {
    const idea = p.brief.length > 80 ? `${p.brief.slice(0, 80)}…` : p.brief;
    this.el.dialog.querySelector("#replace-text").textContent =
      `Your project "${idea}" will be deleted from this browser.`;
    return new Promise((resolve) => {
      this.el.dialog.returnValue = "";
      this.el.dialog.addEventListener("close", () => resolve(this.el.dialog.returnValue === "replace"), { once: true });
      this.el.dialog.showModal();
    });
  }
}
