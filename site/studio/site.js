// Boots the browser runtime in the page's assistant section, counts the visitor's
// messages for the Project store, and mounts the page parts that work without it.
// Task 11 adds the trace wiring for the Activity log.
import { store } from "./js/app-state.js";
import { PreviewView } from "./js/ui/preview.js";

/**
 * Mounts the runtime and reports the result in the status line.
 */
export class StudioMount {
  /**
   * Create the page parts that do not need the runtime, so the page works even when the
   * runtime does not boot.
   */
  static mountPage() {
    StudioMount.store = store;
    StudioMount.preview = new PreviewView(document.querySelector("#preview"), store);
    // For the browser checks in tests/.
    window.__studio = { store, preview: StudioMount.preview };
  }

  /**
   * Give each visitor message a turn number before it runs, so the store can tell
   * whether a Round already ended in this message (design "The next step is decided in
   * code"). The runtime's chat calls engine.runTurn through streamTurn.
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
  static async start() {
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
      status.textContent = StudioMount.needsKey(booted.engine)
        ? "The studio needs your Gemini API key. Add it in AI model settings below; it stays in this browser."
        : "Assistant connected to your AI provider.";
      return booted.engine;
    } catch (error) {
      status.textContent = "The assistant could not load. The rest of the page still works.";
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
  await StudioMount.start();
}
