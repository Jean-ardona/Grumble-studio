// One-click actions above the chat box, so the visitor never has to guess what to type.
// Which buttons show is decided in code from the Project store's next_step, never by a
// model. A click sends the matching message as if the visitor had typed it, and the lead
// still reads next_step itself before it acts (requirement 8).
//
// The table below is the one place to change when the steps change.

/** next_step → buttons. say: send it. prefill: put it in the box for the visitor to finish. */
export const ACTIONS = {
  write_checks: [{ label: "Start the team", say: "Go on.", primary: true }],
  confirm_checks: [
    { label: "Build it", say: "Build it.", primary: true },
    { label: "Change something", prefill: "I want to change: " },
  ],
  write_app: [{ label: "Build it", say: "Build it.", primary: true }],
  run_tests: [{ label: "Run the tests", say: "Go on.", primary: true }],
  fix_app: [{ label: "Next round", say: "Go on with the next round.", primary: true }],
  wait_for_visitor: [
    { label: "Next round", say: "Go on with the next round.", primary: true },
    { label: "Change something", prefill: "I want to change: " },
  ],
  done: [{ label: "Change something", prefill: "I want to change: " }],
  round_limit: [{ label: "Change something", prefill: "I want to change: " }],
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
      b.disabled = this.busy && !a.prefill;
      b.addEventListener("click", () => (a.say ? this.assistant.send(a.say) : this.assistant.prefill(a.prefill, true)));
      return b;
    }));
  }
}
