// Registers Agent Studio's operations with the runtime.
import { App } from "./script.js";

class SiteActions {
  static registerActions(actions) {
    actions.register({
      name: "prepare_review",
      description: "Prepare the current app for the customer panel. Call it first, then in your next reply ask the customer. The app's code and screen measurements go with the customer call as private data; this result only gives their size and fingerprint.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      slyData: { reads: [], writes: ["app_bundle"] },
      execute: SiteActions.prepareReview,
    });
  }

  static async prepareReview() {
    const html = App.page.html;
    const metrics = await App.page.measure();
    const sha256 = await App.sha256(html);
    // Kept for the test driver, so it can compare with what Gérard received.
    window.__studioSent = { bytes: html.length, sha256, metrics };
    return {
      ok: true,
      bytes: html.length,
      sha256: sha256.slice(0, 16),
      sly_data: { app_bundle: { html, metrics } },
    };
  }
}

export const registerActions = SiteActions.registerActions;
