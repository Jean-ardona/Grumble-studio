// The Transcript card in the Workspace: runs the transcription when the Project has audio
// and no words yet, shows the progress and the one-time model download, then the words.
// Each word plays the audio from its time; a double-click corrects its text, never its
// times. See design.md "Transcription" and requirement 2.

import { Transcriber } from "../transcriber.js";
import { clock } from "./start.js";

const CARD = `
  <div class="tr-head">
    <h2>Transcript</h2>
    <span class="chip" id="tr-lang" hidden></span>
    <span class="tr-controls">
      <label class="tr-lang">Language
        <select id="tr-language"><option value="">Detect</option><option value="en">English</option><option value="fr">French</option></select>
      </label>
      <button class="btn btn-sm" type="button" id="tr-run">Transcribe again</button>
      <button class="btn btn-sm btn-ghost" type="button" id="tr-cancel" hidden>Cancel</button>
    </span>
  </div>
  <audio id="tr-audio" controls preload="metadata"></audio>
  <div class="tr-status" id="tr-status" role="status" hidden>
    <span id="tr-status-text"></span>
    <progress id="tr-progress" max="1" value="0"></progress>
  </div>
  <p class="tr-error" id="tr-error" role="alert" hidden></p>
  <p class="tr-hint" id="tr-hint" hidden>Click a word to hear it. Double-click a word to correct its text; its time stays.</p>
  <div class="tr-words" id="tr-words"></div>`;

/**
 * Draws the Transcript card and runs the Transcriber.
 */
export class TranscriptView {
  /**
   * :param store: The ProjectStore.
   * :param getAudio: A function returning {file, name, seconds, url} for the current
   *   Project, or null while the audio is not back from the audio store.
   * :param transcriber: A Transcriber. Defaults to a new one.
   */
  constructor(store, getAudio, transcriber = new Transcriber()) {
    this.store = store;
    this.getAudio = getAudio;
    this.transcriber = transcriber;
    this.running = false;
    this.stopped = false;
    this.error = "";
    this.projectId = null;
    this.audioUrl = null;
    this.shownWords = null;

    this.root = document.createElement("section");
    this.root.className = "transcript-card";
    this.root.setAttribute("aria-label", "Transcript");
    this.root.innerHTML = CARD;
    document.querySelector("#stage").after(this.root);
    const $ = (s) => this.root.querySelector(s);
    this.el = {
      lang: $("#tr-lang"), language: $("#tr-language"), run: $("#tr-run"), cancel: $("#tr-cancel"),
      audio: $("#tr-audio"), status: $("#tr-status"), statusText: $("#tr-status-text"), progress: $("#tr-progress"),
      error: $("#tr-error"), hint: $("#tr-hint"), words: $("#tr-words"),
    };
    this.el.run.addEventListener("click", () => this.start());
    this.el.cancel.addEventListener("click", () => {
      this.stopped = true;
      this.transcriber.cancel();
    });
    this.el.audio.addEventListener("timeupdate", () => this.highlight());
    this.el.words.addEventListener("click", (e) => this.onWord(e));
    this.el.words.addEventListener("dblclick", (e) => this.onEdit(e));
    store.addEventListener("change", () => this.render());
    this.render();
  }

  /** Redraw from the store, and start the transcription when it is due. */
  render() {
    const p = this.store.get();
    this.root.hidden = !p;
    if (!p) return;
    if (p.id !== this.projectId) {
      this.transcriber.cancel();
      this.projectId = p.id;
      this.running = false;
      this.stopped = false;
      this.error = "";
      this.shownWords = null;
    }
    const audio = this.getAudio();
    if (audio && audio.url !== this.audioUrl) {
      this.audioUrl = audio.url;
      this.el.audio.src = audio.url;
    }
    const t = p.transcript;
    this.el.lang.hidden = !t;
    if (t) this.el.lang.textContent = `${Transcriber.LANGUAGES[t.language] || t.language.toUpperCase()} · ${t.words.length} words`;
    this.el.hint.hidden = !t;
    this.el.run.hidden = this.running || !audio;
    this.el.run.textContent = t ? "Transcribe again" : this.error || this.stopped ? "Try again" : "Transcribe";
    this.el.language.disabled = this.running;
    this.el.cancel.hidden = !this.running;
    this.el.error.hidden = !this.error;
    this.el.error.textContent = this.error;
    if (!this.running) this.el.status.hidden = true;
    this.paintWords(t);
    if (!t && audio && !this.running && !this.stopped && !this.error) this.start();
  }

  /**
   * Run the transcription of the current Project's audio and store the result.
   *
   * :return: A Promise that resolves when the run ends, whatever the outcome.
   */
  async start() {
    const audio = this.getAudio();
    const p = this.store.get();
    if (!audio || !p || this.running) return;
    const id = p.id;
    this.running = true;
    this.stopped = false;
    this.error = "";
    this.render();
    const began = performance.now();
    try {
      const language = this.el.language.value || null;
      const result = await this.transcriber.run(audio.file, { language, onProgress: (e) => this.progress(e) });
      if (this.store.get()?.id !== id) return;
      const stored = this.store.setTranscript({ language: result.language, words: result.words });
      if (!stored.ok) {
        this.error = stored.field === "transcript.words"
          ? "No speech found. Try again, or use another file."
          : `The words could not be kept: ${stored.reason}`;
      } else {
        const took = ((performance.now() - began) / 1000).toFixed(1);
        this.store.addLog("studio", `Transcribed ${clock(audio.seconds)} of audio in ${took} s on ${result.device}`);
      }
    } catch (error) {
      if (error.message === "cancelled") this.stopped = true;
      else this.error = TranscriptView.explain(error);
    } finally {
      this.running = false;
      this.render();
    }
  }

  /** :return: A sentence for the visitor from a transcription error. */
  static explain(error) {
    const text = String(error?.message || error);
    if (/fetch|network|load failed|failed to load|Could not (download|load)/i.test(text)) {
      return "Could not download the speech model. Check your connection and try again. Your audio is kept.";
    }
    if (/decode/i.test(text)) return `${text} Your audio is kept; try another file.`;
    return `The transcription failed: ${text} Your audio is kept; try again.`;
  }

  progress(e) {
    const { status, statusText, progress } = this.el;
    status.hidden = false;
    progress.removeAttribute("value");
    if (e.phase === "decode") statusText.textContent = "Reading your audio…";
    else if (e.phase === "load") statusText.textContent = "Loading the speech model…";
    else if (e.phase === "download") {
      statusText.textContent = `Downloading the speech model (${Math.round(e.total / 1048576)} MB), once: ${Math.round((e.loaded / e.total) * 100)} %`;
      progress.value = e.loaded / e.total;
    } else if (e.phase === "detect") statusText.textContent = "Finding the language…";
    else if (e.phase === "transcribe") {
      statusText.textContent = `Finding the words: ${Math.round(e.ratio * 100)} %`;
      progress.value = e.ratio;
    }
  }

  // Words

  paintWords(t) {
    if (!t) {
      this.shownWords = null;
      this.el.words.replaceChildren();
      return;
    }
    const key = t.words.map((w) => w.text).join("\u0001");
    if (key === this.shownWords) return;
    this.shownWords = key;
    this.el.words.replaceChildren(...t.words.map((w) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "tw";
      b.dataset.i = String(w.i);
      b.textContent = w.text;
      b.title = clockMs(w.start);
      return b;
    }));
    this.highlight();
  }

  highlight() {
    const t = this.store.get()?.transcript;
    if (!t) return;
    const now = this.el.audio.currentTime;
    const playing = !this.el.audio.paused || now > 0;
    let current = -1;
    if (playing) for (const w of t.words) if (w.start <= now) current = w.i; else break;
    for (const b of this.el.words.querySelectorAll(".tw.now")) if (Number(b.dataset.i) !== current) b.classList.remove("now");
    if (current >= 0) this.el.words.querySelector(`.tw[data-i="${current}"]`)?.classList.add("now");
  }

  onWord(e) {
    const b = e.target.closest(".tw");
    if (!b) return;
    const word = this.store.get()?.transcript?.words[Number(b.dataset.i)];
    if (!word) return;
    this.el.audio.currentTime = word.start;
    this.el.audio.play().catch(() => {});
  }

  onEdit(e) {
    const b = e.target.closest(".tw");
    if (!b) return;
    const i = Number(b.dataset.i);
    const input = document.createElement("input");
    input.className = "tw-edit";
    input.value = b.textContent;
    input.maxLength = 60;
    input.size = Math.max(4, input.value.length + 1);
    let done = false;
    const finish = (save) => {
      if (done) return;
      done = true;
      const text = input.value.trim();
      if (save && text && text !== b.textContent) {
        const r = this.store.editWord(i, text);
        if (!r.ok) this.shownWords = null;
      }
      this.shownWords = null;
      this.paintWords(this.store.get()?.transcript);
    };
    input.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter") { ev.preventDefault(); finish(true); }
      if (ev.key === "Escape") finish(false);
    });
    input.addEventListener("blur", () => finish(true));
    b.replaceWith(input);
    input.focus();
    input.select();
  }
}

function clockMs(seconds) {
  const m = Math.floor(seconds / 60);
  return `${m}:${(seconds - m * 60).toFixed(2).padStart(5, "0")}`;
}
