// Follows the runtime's trace bus for the page: which agent runs now (the Team rows) and
// one Activity log entry per agent step and per tool or site-action call (requirement 9).
// An entry holds the agent and the tool name only: never arguments, results, a key, the
// audio or the transcript.

/**
 * Turns trace events into "who is working" and log entries.
 */
export class AgentTrace {
  /**
   * :param store: The ProjectStore the entries go to.
   * :param onChange: Called with the name of the agent running now, or null.
   */
  constructor(store, onChange = () => {}) {
    this.store = store;
    this.onChange = onChange;
    this.running = new Map(); // agent span id -> agent name, in start order
    this.names = new Map(); // every agent span id seen -> agent name
  }

  /** :return: The agent that started last and has not ended, or null. */
  current() {
    let name = null;
    for (const agent of this.running.values()) name = agent;
    return name;
  }

  /**
   * Listen to a trace bus.
   *
   * :param trace: The runtime's TraceBus.
   */
  watch(trace) {
    trace.addEventListener("event", (e) => this.handle(e.detail));
  }

  /**
   * :param ev: One trace event.
   */
  handle(ev) {
    if (ev.kind === "agent" && ev.agent) {
      if (ev.phase === "start") {
        this.running.set(ev.id, ev.agent);
        this.names.set(ev.id, ev.agent);
        this.store.addLog(ev.agent, "Started working");
        this.onChange(this.current());
      } else if (ev.phase === "end") {
        this.running.delete(ev.id);
        this.onChange(this.current());
      }
    } else if (ev.kind === "tool" && ev.phase === "start" && ev.tool) {
      const who = this.names.get(ev.parent) || "studio_lead";
      this.store.addLog(who, `Called ${String(ev.tool).replace(/^website_/, "")}`);
    }
  }

  /** Forget everything running, such as after a new chat. */
  reset() {
    this.running.clear();
    this.onChange(null);
  }
}
