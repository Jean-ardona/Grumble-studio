// One-click actions above the chat box, so the visitor never has to guess what to type.
// Which buttons show is decided in code from the Project store's next_step, never by a
// model. A click sends the matching message as if the visitor had typed it, and the lead
// still reads next_step itself before it acts (requirement 8).
//
// The table below is the one place to change when the steps change.

/**
 * next_step -> buttons, from design.md. say: send it. prefill: put it in the box for the
 * visitor to finish. click: press that page button (Export, which task 10 enables).
 */
export const ACTIONS = {
  write_scenes: [{ label: "Make the video", say: "Make the video.", primary: true }],
  review: [{ label: "Review it", say: "Review it.", primary: true }],
  fix_scenes: [
    { label: "Next round", say: "Go on with the next round.", primary: true },
    { label: "Change something", prefill: "I want to change: " },
  ],
  wait_for_visitor: [
    { label: "Next round", say: "Go on with the next round.", primary: true },
    { label: "Change something", prefill: "I want to change: " },
  ],
  approved: [
    { label: "Export", click: "#export-btn", primary: true },
    { label: "Change something", prefill: "I want to change: " },
  ],
  by_wish: [
    { label: "Export", click: "#export-btn", primary: true },
    { label: "Change something", prefill: "I want to change: " },
  ],
  project_limit: [
    { label: "Export", click: "#export-btn", primary: true },
    { label: "Change something", prefill: "I want to change: " },
  ],
  job_limit: [
    { label: "Export", click: "#export-btn", primary: true },
    { label: "Change something", prefill: "I want to change: " },
  ],
};

/**
 * Shows the buttons for the current step, between the messages and the input box.
 */
export class QuickActions {
  /**
   * :param store: The ProjectStore.
   * :param assistant: The AssistantView.
   */
  constructor(store, assistant) {
    this.store = store;
    this.assistant = assistant;
    this.row = document.createElement("div");
    this.row.className = "quick";
    this.row.setAttribute("role", "group");
    this.row.setAttribute("aria-label", "Suggested actions");
    this.busy = false;
    store.addEventListener("change", () => this.render());
    assistant.watchBusy((busy) => {
      this.busy = busy;
      this.render();
    });
  }

  /** Put the row in the chat, once the runtime has mounted it. */
  mount() {
    const bar = document.querySelector("#agent-app .ns-inputbar");
    if (!bar || this.row.isConnected) return;
    bar.before(this.row);
    this.render();
  }

  render() {
    const step = this.store.nextStep();
    const actions = ACTIONS[step] || [];
    this.row.hidden = !actions.length;
    this.row.replaceChildren(...actions.map((a) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = `btn btn-sm${a.primary ? " btn-primary" : ""}`;
      b.textContent = a.label;
      const target = a.click ? document.querySelector(a.click) : null;
      b.disabled = a.click ? !target || target.disabled : this.busy && !a.prefill;
      if (a.click && b.disabled) b.title = "Export is not ready yet";
      b.addEventListener("click", () => {
        if (a.click) document.querySelector(a.click)?.click();
        else if (a.say) this.assistant.send(a.say);
        else this.assistant.prefill(a.prefill, true);
      });
      return b;
    }));
  }
}
