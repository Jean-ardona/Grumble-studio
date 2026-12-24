// The Activity log card in the Workspace: each agent step and site action, newest first,
// with the time, who did it, what it did, and which Project data it changed.
// The log never holds a key, the audio or the transcript (requirement 9.3).

const LABELS = {
  visitor: "You", studio: "Studio", studio_lead: "Studio Lead", writer: "Writer", customer: "Customer",
};

/** :return: A display name for a log actor, such as "studio_lead" -> "Studio Lead". */
export function actorName(who) {
  return LABELS[who] || who;
}

/**
 * Draws the Project's log, newest entry first.
 */
export class ActivityView {
  /**
   * :param store: The ProjectStore.
   */
  constructor(store) {
    this.store = store;
    this.root = document.createElement("section");
    this.root.className = "activity-card";
    this.root.setAttribute("aria-label", "Activity log");
    this.root.innerHTML = `
      <details>
        <summary><h2>Activity log</h2><span class="chip" id="act-count"></span></summary>
        <ol class="act-list" id="act-list"></ol>
      </details>`;
    document.querySelector("#team").after(this.root);
    this.list = this.root.querySelector("#act-list");
    this.count = this.root.querySelector("#act-count");
    store.addEventListener("change", () => this.render());
    this.render();
  }

  render() {
    const p = this.store.get();
    this.root.hidden = !p;
    if (!p) return;
    this.count.textContent = `${p.log.length} entries`;
    const items = [];
    for (let k = p.log.length - 1; k >= 0; k -= 1) {
      const entry = p.log[k];
      const li = document.createElement("li");
      const time = document.createElement("time");
      time.className = "mono";
      time.dateTime = entry.at;
      time.textContent = ActivityView.time(entry.at);
      const who = document.createElement("b");
      who.textContent = actorName(entry.who);
      const what = document.createElement("span");
      what.textContent = entry.what;
      li.append(time, who, what);
      if (entry.changed?.length) {
        const changed = document.createElement("small");
        changed.textContent = `changed: ${entry.changed.join(", ")}`;
        li.append(changed);
      }
      items.push(li);
    }
    this.list.replaceChildren(...items);
  }

  /** :return: "14:03:09" from an ISO time, or the text itself when it is not one. */
  static time(at) {
    const d = new Date(at);
    return Number.isNaN(d.getTime()) ? String(at) : d.toLocaleTimeString([], { hour12: false });
  }
}
