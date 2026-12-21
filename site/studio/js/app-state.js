// The one Project store of the page. site.js and site-actions.js both import this module
// by the same URL, so the page and the agents' actions share one store.
import { ProjectStore } from "./project-store.js";

export const store = new ProjectStore();
