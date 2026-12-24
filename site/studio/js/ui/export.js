// The Export button and its progress line: records the current version with the audio,
// shows progress, lets the visitor cancel, and says which format it made (requirement 10.4,
// 10.5). Nothing is stored: the file goes to the visitor's downloads.

import { Exporter } from "../exporter.js";

/**
 * Runs exports from the Workspace.
 */
export class ExportView {
  /**
   * :param store: The ProjectStore.
   * :param getAudio: A function returning {url} for the Project's audio, or null.
   * :param onStart: Called when an export starts, so the players can pause.
   */
  constructor(store, getAudio, onStart = () => {}) {
    this.store = store;
    this.getAudio = getAudio;
    this.onStart = onStart;
    this.controller = null;
    this.button = document.querySelector("#export-btn");
    this.status = document.createElement("div");
    this.status.className = "export-status";
    this.status.setAttribute("role", "status");
    this.status.hidden = true;
    this.status.innerHTML = `
      <span id="export-text"></span>
      <progress id="export-progress" max="1" value="0" hidden></progress>
      <button class="btn btn-sm btn-ghost" type="button" id="export-cancel" hidden>Cancel</button>`;
    document.querySelector(".work-head").after(this.status);
    this.text = this.status.querySelector("#export-text");
    this.progress = this.status.querySelector("#export-progress");
    this.cancel = this.status.querySelector("#export-cancel");
    this.button.title = "";
    this.button.addEventListener("click", () => this.start());
    this.cancel.addEventListener("click", () => this.controller?.abort());
    store.addEventListener("change", () => this.render());
    this.render();
  }

  /** Enable the button when there is a version, audio, and no export running. */
  render() {
    const ready = !!this.store.currentVersion() && !!this.store.get()?.transcript && !!this.getAudio();
    this.button.disabled = !ready || !!this.controller;
    this.button.title = ready ? "" : "Export needs a version of the video";
  }

  /** Say something under the head, with no progress bar. */
  say(text) {
    this.status.hidden = !text;
    this.text.textContent = text;
    this.progress.hidden = true;
    this.cancel.hidden = true;
  }

  async start() {
    if (this.controller) return;
    const p = this.store.get();
    const version = this.store.currentVersion();
    const audio = this.getAudio();
    if (!p || !version || !audio) return;
    const type = Exporter.pickType();
    if (!type) {
      this.say("This browser cannot export video. Try Chrome.");
      return;
    }
    this.onStart();
    this.controller = new AbortController();
    this.render();
    this.status.hidden = false;
    this.text.textContent = `Exporting version ${version.n} as ${type.label}. It runs in real time, keep this tab open.`;
    this.progress.hidden = false;
    this.progress.value = 0;
    this.cancel.hidden = false;
    try {
      const { blob } = await Exporter.run({
        plan: version.plan, transcript: p.transcript, format: p.format, audioUrl: audio.url, type,
        onProgress: (v) => { this.progress.value = v; },
        signal: this.controller.signal,
      });
      const name = Exporter.fileName(p.brief, version.n, type.ext);
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 60000);
      this.say(`Saved ${name} (${type.label}).`);
    } catch (error) {
      this.say(error.name === "AbortError" ? "Export cancelled. Nothing was saved." : `Export failed: ${error.message}`);
    } finally {
      this.controller = null;
      this.render();
    }
  }
}
