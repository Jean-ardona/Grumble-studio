// Boots the browser runtime into the page's chat slots, counts the visitor's messages for
// the Project store, and mounts the page parts, which work without the runtime.
import { store } from "./js/app-state.js";
import { AudioStore } from "./js/audio-store.js";
import { StartView } from "./js/ui/start.js";
import { WorkView } from "./js/ui/work.js";
import { TranscriptView } from "./js/ui/transcript.js";
import { AssistantView } from "./js/ui/assistant.js";
import { QuickActions } from "./js/ui/actions.js";

/**
 * Mounts the page and the runtime, and moves between the Start screen and the Workspace.
 */
export class StudioMount {
  /**
   * The audio of the current Project: {file, name, seconds, url}. Made from the file the
   * visitor chose, or read back from the audio store after a reload. It stays in this
   * browser: nothing sends it anywhere.
   */
  static audio = null;

  /** Keeps the audio Blob in IndexedDB. */
  static audioStore = new AudioStore();
  /**
   * Create the page parts that do not need the runtime, so the page works even when the
   * runtime does not boot.
   */
  static mountPage() {
    StudioMount.store = store;
    StudioMount.assistant = new AssistantView();
    StudioMount.actions = new QuickActions(store, StudioMount.assistant);
    StudioMount.start = new StartView(store, (request) => StudioMount.startProject(request));
    StudioMount.work = new WorkView(store);
    StudioMount.transcript = new TranscriptView(store, () => StudioMount.audio);
    StudioMount.assistant.watchBusy((busy) => StudioMount.work.setWorking(busy));

    document.querySelector("#logo").addEventListener("click", (e) => {
      e.preventDefault();
      StudioMount.show("start");
    });
    for (const button of document.querySelectorAll("[data-go]")) {
      button.addEventListener("click", () => StudioMount.show(button.dataset.go));
    }
    // A Project made or deleted elsewhere moves the screen.
    let shownId = store.get()?.id ?? null;
    store.addEventListener("change", () => {
      const id = store.get()?.id ?? null;
      if (id !== shownId) StudioMount.show(id ? "workspace" : "start");
      shownId = id;
      document.querySelector("#back-to-project").hidden = !id;
    });
    document.querySelector("#back-to-project").hidden = !store.get();
    StudioMount.show(store.get() ? "workspace" : "start");
    // For the browser checks in tests/.
    window.__studio = { store, show: StudioMount.show, work: StudioMount.work, mount: StudioMount };
    StudioMount.restoreAudio().then(() => StudioMount.transcript.render());
  }

  /**
   * Show one screen.
   *
   * :param view: "start" or "workspace". The Workspace needs a Project.
   */
  static show(view) {
    const target = view === "workspace" && store.get() ? "workspace" : "start";
    const changed = StudioMount.view !== target;
    StudioMount.view = target;
    document.querySelector("#view-start").hidden = target !== "start";
    document.querySelector("#view-workspace").hidden = target !== "workspace";
    for (const el of document.querySelectorAll("[data-view='start']")) el.hidden = target !== "start";
    document.body.dataset.screen = target;
    StudioMount.assistant.setView(target);
    if (changed) window.scrollTo(0, 0);
  }

  /**
   * Start a Project from the Start screen: keep the audio in the browser, then show the
   * Workspace. The team starts once the transcript exists (tasks 3 and 7), so nothing is
   * sent to the chat yet.
   *
   * :param request: {brief, format, audio: {file, name, seconds, url}}.
   * :return: {ok: true} or {ok: false, reason}.
   */
  static async startProject({ brief, format, audio }) {
    if (StudioMount.assistant.busy()) {
      return { ok: false, reason: "The team is still answering your last message. Start the new video when it is done." };
    }
    const previous = store.get()?.id ?? null;
    const r = store.create({ brief, format, audio: { name: audio.name, bytes: audio.file.size, seconds: audio.seconds } });
    if (!r.ok) return r;
    try {
      await StudioMount.audioStore.put(r.id, audio.file);
    } catch (error) {
      store.deleteProject();
      return { ok: false, reason: error.message };
    }
    if (previous) StudioMount.audioStore.delete(previous).catch(() => {});
    StudioMount.audio = audio;
    StudioMount.assistant.newChat();
    StudioMount.show("workspace");
    StudioMount.work.render();
    StudioMount.transcript.render();
    return { ok: true };
  }

  /**
   * After a reload, read the Project's audio back from the audio store.
   *
   * :return: True when the audio is back in StudioMount.audio.
   */
  static async restoreAudio() {
    const p = store.get();
    if (!p || StudioMount.audio) return false;
    try {
      const blob = await StudioMount.audioStore.get(p.id);
      if (!blob) return false;
      const file = new File([blob], p.audio.name, { type: blob.type });
      StudioMount.audio = { file, name: p.audio.name, seconds: p.audio.seconds, url: URL.createObjectURL(file) };
      return true;
    } catch (error) {
      console.error("Could not restore the audio", error);
      return false;
    }
  }
  /**
   * Give each visitor message a turn number before it runs, so the store can tell
   * whether a Round already ended in this message. The runtime's chat calls
   * engine.runTurn through streamTurn.
   *
   * :param engine: The runtime's engine.
   */
  static countTurns(engine) {
    const runTurn = engine.runTurn.bind(engine);
    engine.runTurn = (...args) => {
      store.beginTurn();
      return runTurn(...args);
    };
  }

  /**
   * Boot the runtime. The page keeps working, and says so, when it does not boot.
   *
   * :return: The runtime engine, or null when boot failed.
   */
  static async startRuntime() {
    const status = document.querySelector("#assistant-status");
    const siteBase = new URL("./", import.meta.url).href;
    try {
      // Loaded here, so a missing or broken runtime is reported too.
      const { boot } = await import("./runtime/index.js");
      const booted = await boot("#agent-app", {
        originUrl: siteBase,
        sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", siteBase).href,
      });
      StudioMount.engine = booted.engine;
      StudioMount.countTurns(booted.engine);
      const needsKey = StudioMount.needsKey(booted.engine);
      StudioMount.assistant?.connected(needsKey);
      StudioMount.actions?.mount();
      status.textContent = needsKey
        ? "The studio needs your AI key before the team can start. It stays in this browser."
        : "The team is ready. Use the buttons, or type what you want.";
      return booted.engine;
    } catch (error) {
      status.textContent = "The assistant could not load, so the team cannot answer. The rest of the page still works. Try reloading the page.";
      StudioMount.assistant?.failed();
      console.error("Assistant startup failed", error);
      return null;
    }
  }

  /**
   * Same test as the runtime's "API key required" badge in runtime/ui.js.
   *
   * :param engine: The runtime's engine.
   * :return: True when the site uses a real model, does not pay for it, and has no key.
   */
  static needsKey(engine) {
    return !engine.mockLLM
      && !engine.publisherFundedLLM
      && (!engine.byokKey || engine.byokKey === "demo");
  }
}

if (typeof window !== "undefined") {
  StudioMount.mountPage();
  await StudioMount.startRuntime();
}
