// The Workspace, right of the chat: the project head, the stage where the video will play,
// and the team. While the agents work, the stage plays a simulated build (words appearing,
// scenes drawing, a scrub bar filling) so the visitor sees something happening. It is a
// stand-in: the Renderer (voice-to-video spec) replaces the sample frame with the real video.

import { clock } from "./start.js";
import { Player } from "./player.js";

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
    <div class="player" id="player" hidden></div>
  </div>
  <div class="stage-side">
    <h2 id="stage-heading">Ready when you are</h2>
    <p class="sub" id="stage-sub">Send a message to the team and watch it work.</p>
    <ol class="phases" id="phases">
      ${PHASES.map((p, i) => `<li data-phase="${i}"><i>${i + 1}</i><span>${p.text}</span></li>`).join("")}
    </ol>
    <p class="note">Preview of the build. The video appears here once a version exists.</p>
  </div>`;

const TEAM = [
  { id: "lead", name: "Studio Lead", what: "Leads each round and talks to you", icon: "◎", tone: "blue" },
  { id: "writer", name: "Writer", what: "Plans and fixes the scenes", icon: "✎", tone: "violet" },
  { id: "customer", name: "Customer", what: "Picky, impatient, reviews every version", icon: "☹", tone: "warn" },
];

/**
 * Draws the project head, the stage and the team.
 */
export class WorkView extends EventTarget {
  /**
   * :param store: The ProjectStore.
   * :param getAudio: A function returning {url} for the current Project's audio, or null
   *   while it is not back from the audio store.
   */
  constructor(store, getAudio = () => null) {
    super();
    this.store = store;
    this.viewing = null;
    this.getAudio = getAudio;
    this.working = false;
    this.phase = 0;
    this.timer = null;
    this.agent = null;
    const $ = (s) => document.querySelector(s);
    this.el = {
      title: $("#project-title"), idea: $("#project-idea"), format: $("#format-chip"),
      audio: $("#audio-chip"), round: $("#round-chip"), stage: $("#stage"), team: $("#team"),
    };
    this.el.stage.innerHTML = STAGE;
    this.player = new Player(this.el.stage.querySelector("#player"));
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
    if (!p) { this.viewing = null; return; }
    // A new current version, or a new version, brings the player back to the current one.
    const marker = `${p.id}:${p.current}:${p.versions.length}`;
    if (marker !== this.marker) { this.marker = marker; this.viewing = null; }
    this.el.title.textContent = "Your video";
    this.el.idea.textContent = `"${p.brief}"`;
    this.el.format.textContent = p.format === "horizontal" ? "Horizontal 16:9" : "Vertical 9:16";
    this.el.audio.textContent = `${p.audio.name} · ${clock(p.audio.seconds)}`;
    this.el.audio.hidden = false;
    this.el.round.textContent = this.store.roundLabel() || "No round yet";
    this.el.stage.querySelector("#device").className = `device ${p.format === "horizontal" ? "horizontal" : "vertical"}`;
    const version = this.shownVersion();
    const audio = this.getAudio();
    if (version && p.transcript) {
      this.player.load({
        key: `${p.id}:${version.n}:${p.format}:${audio?.url ?? ""}`,
        plan: version.plan, transcript: p.transcript, format: p.format,
        audioUrl: audio?.url ?? "", seconds: p.audio.seconds,
      });
    } else {
      this.player.load(null);
    }
    this.paint();
  }

  /**
   * :return: The version the player shows: the one the visitor opened, else the current one.
   */
  shownVersion() {
    const p = this.store.get();
    return p?.versions.find((v) => v.n === this.viewing) || this.store.currentVersion();
  }

  /**
   * Open a version in the player.
   *
   * :param n: A version number, or null for the current version.
   */
  view(n) {
    this.viewing = n;
    this.render();
    this.dispatchEvent(new Event("view"));
  }

  /**
   * Light the team row of the agent the trace says is running.
   *
   * :param name: An agent name such as "studio_lead", or null when none runs.
   */
  setActiveAgent(name) {
    const id = name === "studio_lead" ? "lead" : name;
    if (id === this.agent) return;
    this.agent = id;
    this.paint();
  }

  /**
   * Show the video at a time, such as from a complaint in the review.
   *
   * :param time: Seconds from the start.
   */
  jumpTo(time) {
    if (!this.store.currentVersion()) return;
    if (this.viewing !== null) this.view(null);
    this.player.seekTo(time);
    this.el.stage.scrollIntoView({ block: "nearest", behavior: "smooth" });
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
    // The simulated build shows while the team works; the player once a version exists.
    const version = this.shownVersion();
    const showPlayer = !!version && !this.working && !!this.store.get()?.transcript;
    stage.classList.toggle("working", this.working);
    stage.classList.toggle("has-video", showPlayer);
    stage.querySelector("#device").hidden = showPlayer;
    stage.querySelector("#player").hidden = !showPlayer;
    if (!showPlayer) this.player.audio.pause();
    stage.querySelector("#stage-heading").textContent = showPlayer ? `Version ${version.n}${version.n === this.store.get().current ? "" : " (not current)"}`
      : this.working ? PHASES[this.phase].text + "…" : "Ready when you are";
    stage.querySelector("#stage-sub").textContent = showPlayer ? version.summary
      : this.working ? "The team is on it. You can keep reading the chat."
        : "Send a message to the team and watch it work.";
    for (const li of stage.querySelectorAll("#phases li")) {
      const i = Number(li.dataset.phase);
      li.className = this.working ? (i < this.phase ? "done" : i === this.phase ? "now" : "") : "";
    }
    // The trace says which agent runs; the simulated phase only stands in when it is silent.
    const active = this.working ? (this.agent || PHASES[this.phase].who) : null;
    for (const row of this.el.team.querySelectorAll(".agent")) {
      const on = row.dataset.agent === active;
      row.classList.toggle("active", on);
      const chip = row.querySelector(".status");
      chip.className = `chip status ${on ? "chip-accent" : ""}`;
      chip.textContent = on ? "Working…" : this.working ? "Waiting" : "Ready";
    }
  }
}
