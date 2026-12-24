// The assistant around the runtime's chat: the chat dock (fixed on the left of the
// Workspace, a floating panel on the Start screen), the AI model settings drawer behind the
// model pill, the "key needed" state, and the notice when the runtime does not boot.
// The runtime's own controls keep their ids (#ns-key, #ns-input, #ns-send) for the Stage 1
// check; styles.css restyles them under #agent-app.

/**
 * Runs the dock, the drawer and the model pill.
 */
export class AssistantView {
  constructor() {
    const $ = (s) => document.querySelector(s);
    this.el = {
      dock: $("#chat-dock"), status: $("#assistant-status"), keyButton: $("#key-button"), live: $("#live"),
      launcher: $("#chat-launcher"), drawer: $("#settings-drawer"), close: $("#drawer-close"),
      pill: $("#model-pill"), name: $("#model-name"), note: $("#model-note"), keyNeeded: $("#key-needed"),
      chatSlot: $('#agent-app [data-ns-slot="chat"]'),
    };
    this.view = "start";
    this.opener = null;
    for (const opener of [this.el.pill, this.el.keyButton]) {
      opener.addEventListener("click", () => this.setDrawer(this.el.drawer.hidden, opener));
    }
    this.el.close.addEventListener("click", () => this.setDrawer(false));
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !this.el.drawer.hidden && !document.querySelector("dialog[open]")) this.setDrawer(false);
    });
    this.el.launcher.addEventListener("click", () => this.setDockOpen(this.el.dock.hidden));
  }

  /**
   * Show the chat for a screen: always on the Workspace, behind the launcher on Start.
   *
   * :param view: "start" or "workspace".
   */
  setView(view) {
    this.view = view;
    this.el.launcher.hidden = view !== "start";
    this.setDockOpen(view === "workspace");
  }

  setDockOpen(open) {
    this.el.dock.hidden = !open;
    this.el.launcher.setAttribute("aria-expanded", String(open));
    document.body.classList.toggle("dock-open", open);
    if (open && this.view === "start") this.input()?.focus();
  }

  /**
   * Open or close the settings drawer.
   *
   * :param open: True to open.
   * :param opener: The button that opened it, which gets the focus back.
   */
  setDrawer(open, opener = null) {
    if (open === !this.el.drawer.hidden) return;
    this.el.drawer.hidden = !open;
    for (const b of [this.el.pill, this.el.keyButton]) b.setAttribute("aria-expanded", String(open));
    if (open) {
      this.opener = opener;
      (this.el.drawer.querySelector("#ns-key:not([hidden])") || this.el.close).focus();
    } else {
      this.opener?.focus();
      this.opener = null;
    }
  }

  /**
   * Call after the runtime mounted.
   *
   * :param needsKey: True when the visitor still has to add a key.
   */
  connected(needsKey) {
    this.el.keyNeeded.hidden = !needsKey;
    this.el.keyButton.hidden = !needsKey;
    this.el.pill.classList.toggle("needs-key", needsKey);
    this.setNotice(needsKey);
    this.observeBusy();
    this.labelMessages();
    // The runtime's list of connected actions is for developers: it goes in the drawer.
    const actions = document.querySelector("#agent-app .ns-chat > .ns-action-status");
    if (actions) document.querySelector("#settings-drawer .devview").append(actions);
    const inUse = document.querySelector("#ns-in-use");
    const update = () => this.updatePill(needsKey, inUse ? inUse.textContent : "");
    update();
    if (inUse) new MutationObserver(update).observe(inUse, { childList: true, characterData: true, subtree: true });
    // The runtime opens its settings when it needs the visitor there, such as after a
    // refused key. Its <details> sits in the drawer, so open the drawer too.
    const details = document.querySelector("#agent-app .ns-settings");
    if (details) {
      new MutationObserver(() => { if (details.open) this.setDrawer(true); })
        .observe(details, { attributes: true, attributeFilter: ["open"] });
    }
  }

  /**
   * Call fn with true when the team starts answering and false when it stops.
   *
   * :param fn: A function taking a boolean.
   */
  watchBusy(fn) {
    this.busyHandlers = [...(this.busyHandlers || []), fn];
  }

  /** Start watching the runtime's input bar. Needs the runtime to be mounted. */
  observeBusy() {
    const bar = document.querySelector("#agent-app .ns-inputbar");
    if (!bar) return;
    new MutationObserver(() => {
      const busy = this.busy();
      this.el.live.hidden = !busy;
      for (const handler of this.busyHandlers || []) handler(busy);
    }).observe(bar, { attributes: true, attributeFilter: ["data-turn-active"] });
  }

  /**
   * Put the sender on each chat message, as data-from, which styles.css draws above it.
   * The visitor sends the user messages. The Studio Lead is the only agent that talks to
   * the visitor: Writer and Customer answer the lead, and the page shows their work in
   * the Team and the Review.
   */
  labelMessages() {
    const msgs = document.querySelector("#ns-msgs");
    if (!msgs) return;
    const label = () => {
      for (const m of msgs.querySelectorAll(".ns-msg:not([data-from]):not(.ns-turn-status)")) {
        m.dataset.from = m.classList.contains("user") ? "You" : "Studio Lead";
      }
    };
    label();
    new MutationObserver(label).observe(msgs, { childList: true });
  }

  /**
   * Show the status line above the chat only when it asks the visitor for something.
   * Screen readers read it either way.
   *
   * :param show: True to show it.
   */
  setNotice(show) {
    this.el.dock.classList.toggle("quiet", !show);
  }

  updatePill(needsKey, inUseText) {
    if (needsKey) {
      this.el.name.textContent = "Add your AI key";
      this.el.note.textContent = "Needed to start · stays in this browser";
      return;
    }
    const parts = String(inUseText).replace(/^In use:\s*/, "").split(" · ").map((s) => s.trim()).filter(Boolean);
    if (!parts.length) return;
    if (parts.length === 1) {
      this.el.name.textContent = parts[0];
      this.el.note.textContent = "AI model settings";
      return;
    }
    this.el.name.textContent = AssistantView.modelLabel(parts[1]);
    this.el.note.textContent = `${parts[0]} · your key · stays in this browser`;
  }

  /** "gemini-3.5-flash-lite (this site's model)" → "Gemini 3.5 Flash-Lite". */
  static modelLabel(text) {
    const model = String(text).replace(/\s*\(this site's model\)$/, "").replace(/^models\//, "");
    if (!/^gemini-/i.test(model)) return model;
    return model.split("-").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ").replace(/ Lite$/, "-Lite");
  }

  /** Call when the runtime did not boot: say so instead of showing a chat that cannot answer. */
  failed() {
    this.el.chatSlot.hidden = true;
    this.el.dock.classList.add("failed");
    this.setNotice(true);
    this.el.name.textContent = "Assistant unavailable";
    this.el.note.textContent = "The rest of the page still works";
  }

  input() {
    return document.querySelector("#ns-input");
  }

  /** :return: True while the team is answering a message. */
  busy() {
    return document.querySelector("#agent-app .ns-inputbar")?.dataset.turnActive === "true";
  }

  /** Send a message as if the visitor typed it. */
  send(text) {
    const input = this.input();
    const send = document.querySelector("#ns-send");
    if (!input || !send) return false;
    input.value = text;
    send.click();
    return true;
  }

  /**
   * Put a message in the box for the visitor to send or finish.
   *
   * :param text: The text.
   * :param focus: True to move the cursor to the end of the box.
   */
  prefill(text, focus = false) {
    const input = this.input();
    if (!input) return;
    if (focus) {
      input.value = text;
      input.focus();
      input.setSelectionRange(text.length, text.length);
    } else if (!input.value) {
      input.value = text;
    }
  }

  /** Clear the conversation, so a new Project starts with a fresh history. */
  newChat() {
    document.querySelector("#ns-newchat")?.click();
  }
}
