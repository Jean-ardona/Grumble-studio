// Registers Grumble Studio's operations with the agent runtime.
// agent-manifest.json loads this module through "actions.module". Only the names in
// "actions.agentTools" become model tools, called website_<name>.
//
// Each action is a thin wrapper over the modules in js/: the Project store decides what
// may change and the next step, the Check vocabulary and the App validator check what
// the agents write, and the Tester decides pass or fail. See design.md "Site actions".
// Every action returns {ok: false, reason, field} for input it cannot use, changes
// nothing then, and never throws for bad input. None is irreversible: the visitor can
// make an earlier version current, and deletes a Project only with a page button.
import { store } from "./js/app-state.js";
import { CheckVocabulary } from "./js/check-vocabulary.js";
import { AppValidator } from "./js/app-validator.js";

const TARGET = {
  type: "object",
  description: "Exactly one of: testid (a name in hooks); role with name; label; text.",
  additionalProperties: false,
  properties: {
    testid: { type: "string", maxLength: 40 },
    role: { type: "string", enum: CheckVocabulary.ROLES },
    name: { type: "string", maxLength: 100 },
    label: { type: "string", maxLength: 100 },
    text: { type: "string", maxLength: 100 },
  },
};

const STEP = {
  type: "object",
  additionalProperties: false,
  required: ["do"],
  properties: {
    do: { type: "string", enum: Object.keys(CheckVocabulary.STEPS) },
    target: TARGET,
    text: { type: "string", maxLength: 200 },
    key: { type: "string", enum: CheckVocabulary.KEYS },
    value: { type: "string", maxLength: 200 },
    checked: { type: "boolean" },
    ms: { type: "integer", minimum: 0, maximum: 1000 },
  },
};

const EXPECTATION = {
  type: "object",
  additionalProperties: false,
  required: ["is", "target"],
  properties: {
    is: { type: "string", enum: Object.keys(CheckVocabulary.EXPECTS) },
    target: TARGET,
    text: { type: "string", maxLength: 200 },
    value: { type: "string", maxLength: 200 },
    checked: { type: "boolean" },
    equals: { type: "integer", minimum: 0, maximum: 1000 },
    atLeast: { type: "integer", minimum: 0, maximum: 1000 },
    by: { type: "integer", minimum: -1000, maximum: 1000 },
  },
};

const SUMMARY = { type: "string", maxLength: 140, description: "One line on what changed, for the visitor." };

/**
 * Describes the site's operations as actions the agents can call.
 */
export class SiteActions {
  /**
   * Register every site action with the runtime.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    for (const definition of SiteActions.definitions()) {
      actions.register(definition);
    }
  }

  /** :return: The six action definitions. */
  static definitions() {
    return [
      {
        name: "get_project",
        description: "Read the project: idea, next_step (follow it), round, checks, current version and the last test failures. Call it first in every turn. Set confirm to true only when the visitor asks to build with the checks shown; it works only while next_step is confirm_checks.",
        effect: "write",
        inputSchema: { type: "object", additionalProperties: false, properties: { confirm: { type: "boolean" } } },
        execute: SiteActions.safe(SiteActions.getProject),
      },
      {
        name: "set_checks",
        description: "Store the hooks and 3 to 8 acceptance checks for the idea, replacing earlier ones. Call it only when the visitor asks for an app or for changed checks. Refusals give the first problem's path, such as checks[2].steps[0].target.",
        effect: "write",
        inputSchema: {
          type: "object",
          additionalProperties: false,
          required: ["hooks", "checks"],
          properties: {
            hooks: { type: "array", maxItems: 30, description: "data-testid names the app must have.", items: { type: "string", maxLength: 40 } },
            checks: {
              type: "array",
              maxItems: 12,
              items: {
                type: "object",
                additionalProperties: false,
                required: ["id", "title", "steps", "expect"],
                properties: {
                  id: { type: "string", maxLength: 40 },
                  title: { type: "string", maxLength: 140 },
                  steps: { type: "array", maxItems: 12, items: STEP },
                  expect: { type: "array", maxItems: 6, items: EXPECTATION },
                },
              },
            },
          },
        },
        execute: SiteActions.safe(SiteActions.setChecks),
      },
      {
        name: "get_app",
        description: "Read the current app version's number and full HTML.",
        effect: "read",
        inputSchema: { type: "object", additionalProperties: false, properties: {} },
        execute: SiteActions.safe(SiteActions.getApp),
      },
      {
        name: "write_app",
        description: "Store a whole new app as a new version. Call it only when the visitor asks to build and next_step is write_app or fix_app. Returns the version and size, or why it was refused; nothing is stored then.",
        effect: "write",
        inputSchema: {
          type: "object",
          additionalProperties: false,
          required: ["html", "summary"],
          properties: {
            html: { type: "string", maxLength: AppValidator.MAX_BYTES, description: "One complete HTML document with inline CSS and JS." },
            summary: SUMMARY,
          },
        },
        execute: SiteActions.safe(SiteActions.writeApp),
      },
      {
        name: "edit_app",
        description: "Store a fixed version by replacing text in the current app. Call it only when the visitor asks to build and next_step is fix_app. Each find must match the current HTML exactly once, or nothing changes.",
        effect: "write",
        inputSchema: {
          type: "object",
          additionalProperties: false,
          required: ["edits", "summary"],
          properties: {
            edits: {
              type: "array",
              minItems: 1,
              maxItems: 20,
              items: {
                type: "object",
                additionalProperties: false,
                required: ["find", "replace"],
                properties: {
                  find: { type: "string", minLength: 1, maxLength: 4000 },
                  replace: { type: "string", maxLength: 20000 },
                },
              },
            },
            summary: SUMMARY,
          },
        },
        execute: SiteActions.safe(SiteActions.editApp),
      },
      {
        name: "run_tests",
        description: "Test the current version in the sandbox: health checks and acceptance checks, decided in code. Call it only when the visitor asks to build and next_step is run_tests. Returns the pass count and each failure with steps, expected and seen.",
        effect: "write",
        timeoutMs: 120000,
        inputSchema: { type: "object", additionalProperties: false, properties: {} },
        execute: SiteActions.safe(SiteActions.runTests),
      },
    ];
  }

  /**
   * Wrap an action so that an unexpected failure becomes a refusal, never a throw.
   *
   * :param fn: The action's function.
   * :return: An async function that always returns plain data.
   */
  static safe(fn) {
    return async (args) => {
      try {
        return await fn(args && typeof args === "object" ? args : {});
      } catch (error) {
        console.error(`Site action failed: ${fn.name}`, error);
        return { ok: false, reason: "The studio could not do this. Nothing changed.", field: null };
      }
    };
  }

  static noProject() {
    return { ok: false, reason: "There is no project yet. Ask the visitor to describe the app they want.", field: "project", next_step: "no_project" };
  }

  /** Log a refusal, so the visitor sees it in the Activity log. */
  static refused(by, what, result) {
    store.addLog(by, `${what} refused: ${result.reason}`);
    return result;
  }

  // Actions

  static getProject({ confirm }) {
    if (confirm !== undefined && typeof confirm !== "boolean") {
      return { ok: false, reason: "confirm must be true or false.", field: "confirm" };
    }
    if (!store.get()) return SiteActions.noProject();
    let confirmed = false;
    if (confirm === true) {
      const r = store.confirmChecks("studio_lead");
      if (!r.ok) return r;
      confirmed = true;
    }
    return { ok: true, ...(confirmed ? { confirmed } : {}), ...SiteActions.projectView() };
  }

  /** What get_project returns: everything but the App's HTML. */
  static projectView() {
    const p = store.get();
    const step = store.nextStep();
    if (!p) return { next_step: step };
    const v = store.currentVersion();
    const report = store.currentReport();
    return {
      next_step: step,
      idea: p.idea,
      round: p.roundsUsed,
      round_limit: p.roundLimit,
      checks_confirmed: p.checksConfirmed,
      hooks: p.hooks,
      checks: p.checks.map((c, i) => ({ id: c.id, title: c.title, line: p.lines[i] })),
      version: v ? { n: v.n, bytes: v.bytes, summary: v.summary } : null,
      report: report ? { version: report.version, passed: report.passed, total: report.total, failures: SiteActions.failures(report) } : null,
    };
  }

  static failures(report) {
    return report.results.filter((r) => !r.pass).map(({ id, title, steps, expected, seen }) => ({ id, title, steps, expected, seen }));
  }

  static setChecks({ hooks, checks }) {
    if (!store.get()) return SiteActions.noProject();
    const r = store.setChecks(hooks, checks, "product_manager");
    if (!r.ok) return SiteActions.refused("product_manager", "Checks", r);
    return { ok: true, checks: r.lines, next_step: store.nextStep() };
  }

  static getApp() {
    if (!store.get()) return SiteActions.noProject();
    const v = store.currentVersion();
    if (!v) return { ok: false, reason: "There is no app version yet.", field: "version" };
    return { ok: true, version: v.n, html: v.html };
  }

  static writeApp({ html, summary }) {
    if (!store.get()) return SiteActions.noProject();
    const r = store.addVersion(html, summary, "developer");
    if (!r.ok) return SiteActions.refused("developer", "App", r);
    return { ...r, next_step: store.nextStep() };
  }

  static editApp({ edits, summary }) {
    if (!store.get()) return SiteActions.noProject();
    const v = store.currentVersion();
    if (!v) return { ok: false, reason: "There is no app version to edit yet. Use write_app.", field: "edits" };
    const edited = SiteActions.applyEdits(v.html, edits);
    if (!edited.ok) return SiteActions.refused("developer", "Edit", edited);
    const r = store.addVersion(edited.html, summary, "developer");
    if (!r.ok) return SiteActions.refused("developer", "Edit", r);
    return { ...r, next_step: store.nextStep() };
  }

  /**
   * Apply replacements in order. Each find must match the text exactly once at its turn.
   *
   * :param html: The current HTML.
   * :param edits: [{find, replace}].
   * :return: {ok: true, html} or a refusal naming the edit.
   */
  static applyEdits(html, edits) {
    if (!Array.isArray(edits) || edits.length < 1 || edits.length > 20) {
      return { ok: false, reason: "edits must list 1 to 20 replacements.", field: "edits" };
    }
    let text = html;
    for (const [i, edit] of edits.entries()) {
      const field = `edits[${i}].find`;
      if (!edit || typeof edit.find !== "string" || !edit.find || typeof edit.replace !== "string") {
        return { ok: false, reason: "Each edit needs find (non-empty text) and replace (text).", field: `edits[${i}]` };
      }
      const first = text.indexOf(edit.find);
      if (first < 0) {
        return { ok: false, reason: `${field} matches nothing in the current HTML. Copy the text exactly from website_get_app. Nothing changed.`, field };
      }
      if (text.indexOf(edit.find, first + 1) >= 0) {
        const count = text.split(edit.find).length - 1;
        return { ok: false, reason: `${field} matches ${count} times. Include more of the surrounding text so it matches once. Nothing changed.`, field };
      }
      text = text.slice(0, first) + edit.replace + text.slice(first + edit.find.length);
    }
    return { ok: true, html: text };
  }

  static async runTests() {
    const p = store.get();
    if (!p) return SiteActions.noProject();
    const v = store.currentVersion();
    if (!v) return { ok: false, reason: "There is no app version to test yet.", field: "version" };
    if (!p.checksConfirmed) return { ok: false, reason: "The visitor has not confirmed the checks yet.", field: "checks" };
    const existing = store.currentReport();
    if (existing) {
      // The Tester gives the same report for the same version and checks.
      return { ok: true, already_tested: true, ...SiteActions.reportView(existing) };
    }
    const Tester = await SiteActions.loadTester();
    if (!Tester) {
      return { ok: false, reason: "Tests run only in the visitor's browser.", field: null };
    }
    const report = await Tester.run({ html: v.html, version: v.n, checks: p.checks });
    const stored = store.setReport(report, "tester");
    if (!stored.ok) return stored;
    return { ok: true, ...SiteActions.reportView(report) };
  }

  /**
   * The app Tester was removed with the app builder (voice-to-video task 1). Task 7
   * replaces run_tests with review_video. Until then this returns null, which makes
   * run_tests answer {ok: false}; the Node test replaces this method with a stand-in.
   *
   * :return: null.
   */
  static async loadTester() {
    return null;
  }

  static reportView(report) {
    return {
      version: report.version,
      passed: report.passed,
      total: report.total,
      failures: SiteActions.failures(report),
      next_step: store.nextStep(),
    };
  }
}

// The runtime calls the module's registerActions export.
export const registerActions = SiteActions.registerActions;
