// Gérard's own page offers the same review, for a visitor who pastes an app here.
import { GerardReview } from "./review.js";

export const registerActions = (actions) => {
  actions.register({
    name: "review_app",
    description: "Review the app sent as private data, as Gérard would use it. Returns his verdict and findings. Changes nothing.",
    effect: "read",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    slyData: { reads: ["app_bundle"], writes: [] },
    execute: (args, context) => GerardReview.review(context.slyData?.app_bundle),
  });
};
