// The Workspace, right of the chat: the project head, the stage where the video will play,
// and the team. While the agents work, the stage plays a simulated build (words appearing,
// scenes drawing, a scrub bar filling) so the visitor sees something happening. It is a
// stand-in: the Renderer (voice-to-video spec) replaces the sample frame with the real video.

import { clock } from "./start.js";

const PHASES = [
  { who: "lead", text: "Reading your words" },
  { who: "writer", text: "Planning the scenes" },
  { who: "writer", text: "Placing the subtitles" },
  { who: "customer", text: "The Customer is watching" },
];
const PHASE_MS = 2400;

const STAGE = `
  <div class="stage-device">
    <div class="device vertical" id="device">
      <div class="screen s-work">
        <div class="blob blob-1"></div><div class="blob blob-2"></div>
        <div class="show-title" id="stage-title">Your video<br>appears here</div>
        <div class="caption" id="stage-caption">
          <span class="w" style="--i:0">Every</span> <span class="w" style="--i:1">word</span> <span class="w" style="--i:2">lands</span> <span class="w" style="--i:3">on</span> <span class="w" style="--i:4">time</span>
        </div>
        <div class="scrub"><i></i></div>
        <div class="scene-boxes" aria-hidden="true"><i></i><i></i><i></i></div>
      </div>
    </div>
  </div>
  <div class="stage-side">
    <h2 id="stage-heading">Ready when you are</h2>
    <p class="sub" id="stage-sub">Send a message to the team and watch it work.</p>
    <ol class="phases" id="phases">
      ${PHASES.map((p, i) => `<li data-phase="${i}"><i>${i + 1}</i><span>${p.text}</span></li>`).join("")}
    </ol>
    <p class="note">Preview of the build. The real video appears here once the renderer is connected.</p>
  </div>`;

const TEAM = [
  { id: "lead", name: "Studio Lead", what: "Leads each round and talks to you", icon: "◎", tone: "blue" },
  { id: "writer", name: "Writer", what: "Plans and fixes the scenes", icon: "✎", tone: "violet" },
  { id: "customer", name: "Customer", what: "Picky, impatient, reviews every version", icon: "☹", tone: "warn" },
];

/**
 * Draws the project head, the stage and the team.
 */
export class WorkView {
  /**
   * :param store: The ProjectStore.
   */
  constructor(store) {
    this.store = store;
    this.working = false;
    this.phase = 0;
    this.timer = null;
    const $ = (s) => document.querySelector(s);
    this.el = {
      title: $("#project-title"), idea: $("#project-idea"), format: $("#format-chip"),
      audio: $("#audio-chip"), round: $("#round-chip"), stage: $("#stage"), team: $("#team"),
    };
    this.el.stage.innerHTML = STAGE;
    this.el.team.innerHTML = TEAM.map((a) => `
      <div class="agent" data-agent="${a.id}">
        <span class="ic ic-${a.tone}" aria-hidden="true">${a.icon}</span>
        <div><b>${a.name}</b><small>${a.what}</small></div>
        <span class="chip status">Ready</span>
      </div>`).join("");
    store.addEventListener("change", () => this.render());
    this.render();
  }

  render() {
    const p = this.store.get();
    if (!p) return;
    this.el.title.textContent = "Your video";
    this.el.idea.textContent = `"${p.brief}"`;
    this.el.format.textContent = p.format === "horizontal" ? "Horizontal 16:9" : "Vertical 9:16";
    this.el.audio.textContent = `${p.audio.name} · ${clock(p.audio.seconds)}`;
    this.el.audio.hidden = false;
    this.el.round.textContent = this.store.roundLabel() || "No round yet";
    this.el.stage.querySelector("#device").className = `device ${p.format === "horizontal" ? "horizontal" : "vertical"}`;
    this.paint();
  }

  /**
   * Start or stop the simulated build.
   *
   * :param on: True while the agents are answering.
   */
  setWorking(on) {
    if (on === this.working) return;
    this.working = on;
    clearInterval(this.timer);
    this.phase = 0;
    if (on) this.timer = setInterval(() => { this.phase = (this.phase + 1) % PHASES.length; this.paint(); }, PHASE_MS);
    this.paint();
  }

  paint() {
    const stage = this.el.stage;
    stage.classList.toggle("working", this.working);
    stage.querySelector("#stage-heading").textContent = this.working ? PHASES[this.phase].text + "…" : "Ready when you are";
    stage.querySelector("#stage-sub").textContent = this.working
      ? "The team is on it. You can keep reading the chat."
      : "Send a message to the team and watch it work.";
    for (const li of stage.querySelectorAll("#phases li")) {
      const i = Number(li.dataset.phase);
      li.className = this.working ? (i < this.phase ? "done" : i === this.phase ? "now" : "") : "";
    }
    const active = this.working ? PHASES[this.phase].who : null;
    for (const row of this.el.team.querySelectorAll(".agent")) {
      const on = row.dataset.agent === active;
      row.classList.toggle("active", on);
      const chip = row.querySelector(".status");
      chip.className = `chip status ${on ? "chip-accent" : ""}`;
      chip.textContent = on ? "Working…" : this.working ? "Waiting" : "Ready";
    }
  }
}
