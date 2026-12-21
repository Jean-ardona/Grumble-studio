// Boots the runtime in the assistant section.
import "./script.js";

const status = document.querySelector("#assistant-status");
const siteBase = new URL("./", import.meta.url).href;
try {
  const { boot } = await import("./runtime/index.js");
  const booted = await boot("#agent-app", {
    originUrl: siteBase,
    sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", siteBase).href,
  });
  window.__studioEngine = booted.engine;
  const engine = booted.engine;
  const hasKey = !!engine.byokKey && engine.byokKey !== "demo";
  status.textContent = hasKey
    ? "Assistant connected to your AI provider."
    : "No key saved: the assistant runs on the scripted mock model. Add your key in AI model settings below to use a real model.";
} catch (error) {
  status.textContent = "The assistant could not load.";
  console.error("Assistant startup failed", error);
}
