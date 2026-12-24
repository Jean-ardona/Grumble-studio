// The Versions card: every version with its verdict and complaint count. The visitor opens
// any version in the player and can make it the current one, which the next Round starts
// from (requirement 10.1, 10.3).

/** :return: Text on the Review of a version, such as "3 complaints" or "approved". */
export function reviewText(version) {
  const r = version.review;
  if (!r) return "not reviewed";
  if (r.approved) return "approved";
  const n = r.complaints?.length || r.failed;
  return `${n} complaint${n === 1 ? "" : "s"}`;
}

/**
 * Lists the versions and switches the one the player shows.
 */
export class VersionsView {
  /**
   * :param store: The ProjectStore.
   * :param work: The WorkView, which shows the opened version.
   */
  constructor(store, work) {
    this.store = store;
    this.work = work;
    this.root = document.createElement("section");
    this.root.className = "versions-card";
    this.root.setAttribute("aria-label", "Versions");
    document.querySelector("#stage").after(this.root);
    store.addEventListener("change", () => this.render());
    work.addEventListener("view", () => this.render());
    this.render();
  }

  render() {
    const p = this.store.get();
    this.root.hidden = !p || p.versions.length < 1;
    if (this.root.hidden) return;
    const shown = this.work.shownVersion();
    const head = document.createElement("h2");
    head.textContent = "Versions";
    const list = document.createElement("ul");
    list.className = "ver-list";
    for (const v of p.versions) {
      const li = document.createElement("li");
      const open = document.createElement("button");
      open.type = "button";
      open.className = "btn btn-sm";
      open.setAttribute("aria-pressed", String(v.n === shown.n));
      open.textContent = `Version ${v.n}`;
      open.addEventListener("click", () => this.work.view(v.n));
      const note = document.createElement("span");
      note.className = "ver-note";
      note.textContent = `${reviewText(v)}${v.n === p.current ? " · current" : ""}`;
      li.append(open, note);
      list.append(li);
    }
    const nodes = [head, list];
    if (shown.n !== p.current) {
      const make = document.createElement("button");
      make.type = "button";
      make.className = "btn btn-primary btn-sm";
      make.textContent = `Make version ${shown.n} current`;
      make.addEventListener("click", () => {
        if (this.store.makeCurrent(shown.n).ok) this.work.view(null);
      });
      nodes.push(make);
    }
    this.root.replaceChildren(...nodes);
  }
}
