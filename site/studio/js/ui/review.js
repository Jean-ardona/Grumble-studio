// The Review card in the Workspace: the verdict stamp (decided in code), the Customer's
// complaints, and for each one the time in the video, the Measurement behind it, and a
// button that jumps the player there. When the Customer has not worded the review, the
// Measurements' own lines show instead, so the review still stands. Requirement 6.4.

import { clock } from "./start.js";

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/**
 * Draws the Review of the current version.
 */
export class ReviewView {
  /**
   * :param store: The ProjectStore.
   * :param onJump: Called with a time in seconds when the visitor asks to jump there.
   */
  constructor(store, onJump) {
    this.store = store;
    this.onJump = onJump;
    this.root = el("section", "review-card");
    this.root.setAttribute("aria-label", "Review");
    document.querySelector("#stage").after(this.root);
    store.addEventListener("change", () => this.render());
    this.render();
  }

  render() {
    const p = this.store.get();
    const version = this.store.currentVersion();
    this.root.hidden = !p || !version;
    if (this.root.hidden) return;
    const review = version.review;
    const head = el("div", "rv-head");
    head.append(el("h2", "", `Review of version ${version.n}`));
    const stamp = el("span", "stamp");
    if (!review) {
      stamp.textContent = "Not reviewed yet";
      stamp.classList.add("stamp-wait");
    } else if (review.approved) {
      stamp.textContent = "Approved";
      stamp.classList.add("stamp-ok");
    } else {
      stamp.textContent = `${review.failed} of ${review.total} fail`;
      stamp.classList.add("stamp-bad");
    }
    head.append(stamp);
    const body = [head];
    if (!review) {
      body.push(el("p", "rv-empty", "The Customer has not watched this version yet. Use the Review it button."));
    } else if (review.approved) {
      body.push(el("p", "rv-empty", "No Measurement fails. Nothing left to grumble about."));
    } else {
      const worded = review.complaints || [];
      const rows = worded.length
        ? worded.map((c) => {
          const m = review.measurements.find((x) => x.id === c.measurement);
          return { time: c.time ?? m?.time ?? 0, text: c.text, id: c.measurement, m, customer: true };
        })
        : review.measurements.filter((m) => !m.pass).map((m) => ({ time: m.time ?? 0, text: m.seen, id: m.id, m, customer: false }));
      body.push(el("p", "rv-source", worded.length ? "The Customer says:" : "The Customer has not worded this review. The Measurements say:"));
      const list = el("ul", "rv-list");
      for (const r of rows) list.append(this.row(r));
      body.push(list);
    }
    this.root.replaceChildren(...body);
  }

  row({ time, text, id, m, customer }) {
    const li = el("li", "rv-item");
    const jump = el("button", "btn btn-sm", `Jump to ${clock(time)}`);
    jump.type = "button";
    jump.setAttribute("aria-label", `Jump to ${clock(time)} in the video`);
    jump.addEventListener("click", () => this.onJump(time));
    const main = el("div", "rv-main");
    main.append(el("p", "rv-text", customer ? `"${text}"` : text));
    const why = el("p", "rv-why");
    why.append(el("code", "", id));
    if (m) why.append(document.createTextNode(` Expected: ${m.expected} Seen: ${m.seen}`));
    main.append(why);
    li.append(jump, main);
    return li;
  }
}
