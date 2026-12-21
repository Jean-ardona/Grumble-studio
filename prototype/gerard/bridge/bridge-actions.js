// The read this site shares with every agent site: Gérard reviews an app sent to him as
// private data. It runs in a hidden frame on this site's origin and never runs the app.
import { GerardReview } from "../review.js";

class BridgeActions {
  static EVERY_SITE = ["*"];

  static registerActions(actions) {
    actions.register({
      name: "review_app",
      description: "Review the app the calling studio sent as private data, as Gérard would use it. Returns his verdict and findings, each with its evidence. Changes nothing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      slyData: { reads: ["app_bundle"], writes: [] },
      execute: (args, context) => GerardReview.review(context.slyData?.app_bundle),
    });
  }
}

export const registerActions = BridgeActions.registerActions;
