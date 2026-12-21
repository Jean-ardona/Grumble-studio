// The Project store: the one Project in this browser, its versions, reports and log, and
// the next step, decided in code. See design.md "Project data" and "The next step is
// decided in code". No DOM: Node tests pass their own storage and clock.

import { CheckVocabulary } from "./check-vocabulary.js";
import { AppValidator } from "./app-validator.js";

/**
 * Keeps the Project and saves it under STORAGE_KEY after every change.
 *
 * Every method that changes the Project returns {ok: true, ...} or {ok: false, reason,
 * field}, changes nothing when it refuses, and never throws for bad input. A "change"
 * event fires after each accepted change.
 */
export class ProjectStore extends EventTarget {
  static STORAGE_KEY = "grumble.project.v1";
  static SCHEMA = 1;
  static IDEA_MIN = 10;
  static IDEA_MAX = 500;
  static SUMMARY_MAX = 140;
  static ROUND_LIMIT = 3;
  static MAX_VERSIONS = 20;
  static LOG_MAX = 200;
  static LOG_TEXT_MAX = 300;
  static PREVIEW_DATA_MAX = 64 * 1024;

  /** Who may appear in the log and as a version's author. */
  static ACTORS = ["visitor", "studio_lead", "product_manager", "developer", "tester", "studio"];

  /** Steps in which storing a version is allowed, and whether it starts a Round. */
  static STORE_STEPS = { write_app: true, fix_app: true, run_tests: false };

  /**
   * Text that looks like an API key or token. Removed from every text the store keeps,
   * so a key pasted by mistake never lands in the Project or the log.
   */
  static KEY_PATTERNS = [
    /AIza[0-9A-Za-z_-]{30,}/g,                         // Google
    /\bsk-(?:or-|ant-|proj-)?[A-Za-z0-9_-]{16,}/g,     // OpenAI, OpenRouter, Anthropic
    /\b(?:gh[pousr]|glpat|xox[abprs])[-_][A-Za-z0-9_-]{16,}/g,
    /\bBearer\s+[A-Za-z0-9._~+/=-]{16,}/gi,
    /\b(?=[A-Za-z0-9_-]*\d)(?=[A-Za-z0-9_-]*[A-Za-z])[A-Za-z0-9_-]{32,}\b/g, // long mixed tokens
  ];

  /**
   * :param options.storage: An object with getItem and setItem, such as localStorage.
   *   Defaults to globalThis.localStorage.
   * :param options.now: Returns the current time as a Date. For tests.
   * :param options.random: Returns a number in [0, 1). For tests.
   */
  constructor({ storage = globalThis.localStorage, now = () => new Date(), random = Math.random } = {}) {
    super();
    this.storage = storage;
    this.now = now;
    this.random = random;
    this.saveError = null;
    this.project = this.load();
  }

  // Reading

  /** :return: The Project, or null. Callers must not change it. */
  get() {
    return this.project;
  }

  /**
   * The next step, from the table in design.md. Computed here, never by a model.
   *
   * :return: One of no_project, write_checks, confirm_checks, write_app, run_tests,
   *   done, round_limit, wait_for_visitor, fix_app.
   */
  nextStep() {
    const p = this.project;
    if (!p) return "no_project";
    if (!p.checks.length) return "write_checks";
    if (!p.checksConfirmed) return "confirm_checks";
    if (!p.versions.length) return "write_app";
    const report = this.currentReport();
    if (!report) return "run_tests";
    if (report.passed === report.total) return "done";
    if (p.roundsUsed >= p.roundLimit) return "round_limit";
    if (p.lastRoundTurn === p.turn) return "wait_for_visitor";
    return "fix_app";
  }

  /** :return: The current version, or null. */
  currentVersion() {
    const p = this.project;
    return p ? p.versions.find((v) => v.n === p.current) || null : null;
  }

  /**
   * The current version's report, if it tested the current checks. A report on older
   * checks is kept for the record but does not count.
   *
   * :return: The report, or null.
   */
  currentReport() {
    const v = this.currentVersion();
    return v && v.report && v.report.checksRev === this.project.checksRev ? v.report : null;
  }

  /** :return: Such as "Round 2 of 3", or "" when no Round has started. */
  roundLabel() {
    const p = this.project;
    return p && p.roundsUsed ? `Round ${p.roundsUsed} of ${p.roundLimit}` : "";
  }

  // Turns

  /**
   * Start a new turn: one visitor message. site.js calls it before engine.runTurn.
   *
   * :return: The new turn number, or 0 without a Project.
   */
  beginTurn() {
    if (!this.project) return 0;
    this.project.turn += 1;
    this.commit();
    return this.project.turn;
  }

  // Changes

  /**
   * Start a new Project with an idea, replacing the current one. The page asks the
   * visitor to confirm before it replaces one.
   *
   * :param idea: 10 to 500 characters.
   * :return: {ok: true, id} or a refusal.
   */
  create(idea) {
    if (typeof idea !== "string") return refuse("idea", "The idea must be text.");
    const text = ProjectStore.redact(idea.trim());
    if (text.length < ProjectStore.IDEA_MIN || text.length > ProjectStore.IDEA_MAX) {
      return refuse("idea", `Describe the app in ${ProjectStore.IDEA_MIN} to ${ProjectStore.IDEA_MAX} characters; this is ${text.length}.`);
    }
    const at = this.stamp();
    this.project = {
      schema: ProjectStore.SCHEMA,
      id: "p_" + Math.floor(this.random() * 36 ** 8).toString(36).padStart(8, "0"),
      idea: text,
      createdAt: at,
      checksConfirmed: false,
      checksRev: 0,
      hooks: [],
      checks: [],
      lines: [],
      versions: [],
      current: null,
      roundsUsed: 0,
      roundLimit: ProjectStore.ROUND_LIMIT,
      roundOpen: false,
      turn: 0,
      lastRoundTurn: null,
      previewData: {},
      log: [],
    };
    this.log("visitor", `Started a project: ${text}`, ["idea"]);
    this.commit();
    return { ok: true, id: this.project.id };
  }

  /**
   * Store new hooks and Acceptance checks, after the Check vocabulary accepts them. The
   * visitor then confirms them again, and earlier reports stop counting.
   *
   * :param hooks: Hook names.
   * :param checks: Acceptance checks.
   * :param by: Who wrote them.
   * :return: {ok: true, lines} or a refusal with the first problem's path.
   */
  setChecks(hooks, checks, by = "product_manager") {
    if (!this.project) return refuse("project", "There is no project yet. Ask the visitor for an idea.");
    const result = CheckVocabulary.validate(hooks, checks);
    if (!result.ok) return result;
    const p = this.project;
    p.hooks = result.hooks;
    p.checks = result.checks;
    p.lines = result.lines;
    p.checksRev += 1;
    p.checksConfirmed = false;
    this.log(by, `Wrote ${result.checks.length} acceptance checks`, ["hooks", "checks"]);
    this.commit();
    return { ok: true, lines: result.lines };
  }

  /**
   * The visitor said to build with these checks. Works only in the confirm_checks step.
   *
   * :return: {ok: true} or a refusal.
   */
  confirmChecks(by = "studio_lead") {
    const step = this.nextStep();
    if (step !== "confirm_checks") {
      return refuse("confirm", `confirm works only while the checks wait for the visitor's go-ahead; the next step is ${step}.`);
    }
    this.project.checksConfirmed = true;
    this.log(by, "The visitor confirmed the checks", ["checksConfirmed"]);
    this.commit();
    return { ok: true };
  }

  /**
   * Store a new version and make it current. Allowed in write_app and fix_app, where it
   * starts a Round, and in run_tests, where it replaces the untested version of the
   * Round in progress. The App validator must accept the HTML.
   *
   * :param html: The App.
   * :param summary: One line on what changed, up to 140 characters.
   * :param by: Who wrote it.
   * :return: {ok: true, version, bytes, round} or a refusal.
   */
  addVersion(html, summary, by = "developer") {
    const p = this.project;
    if (!p) return refuse("project", "There is no project yet.");
    const step = this.nextStep();
    if (!Object.hasOwn(ProjectStore.STORE_STEPS, step)) {
      return refuse("step", ProjectStore.cannotStore(step));
    }
    if (typeof summary !== "string" || !summary.trim() || summary.trim().length > ProjectStore.SUMMARY_MAX) {
      return refuse("summary", `summary must be one line of 1 to ${ProjectStore.SUMMARY_MAX} characters on what changed.`);
    }
    if (p.versions.length >= ProjectStore.MAX_VERSIONS) {
      return refuse("html", `This project already has ${ProjectStore.MAX_VERSIONS} versions, the most it keeps. The visitor can start a new project.`);
    }
    const check = AppValidator.validate(html);
    if (!check.ok) return check;

    // In run_tests, a version replaces the untested one of the open Round. With no Round
    // open (the checks changed, or the visitor picked an untested version), it starts one.
    const startsRound = ProjectStore.STORE_STEPS[step] || !p.roundOpen;
    if (startsRound && p.roundsUsed >= p.roundLimit) {
      return refuse("step", ProjectStore.cannotStore("round_limit"));
    }
    if (startsRound && p.lastRoundTurn === p.turn) {
      return refuse("step", ProjectStore.cannotStore("wait_for_visitor"));
    }
    if (startsRound) {
      p.roundsUsed += 1;
      p.roundOpen = true;
    }
    const n = p.versions.reduce((max, v) => Math.max(max, v.n), 0) + 1;
    const text = ProjectStore.redact(summary.trim());
    p.versions.push({ n, html, bytes: check.bytes, summary: text, by, round: p.roundsUsed, at: this.stamp(), report: null });
    p.current = n;
    const kb = (check.bytes / 1024).toFixed(1);
    this.log(by, `Saved version ${n} (${kb} KB)${startsRound ? `, starting round ${p.roundsUsed}` : ""}: ${text}`, ["versions", "current"]);
    this.commit();
    return { ok: true, version: n, bytes: check.bytes, round: p.roundsUsed };
  }

  /**
   * Store the Tester's report for the current version. It ends the Round in progress, if
   * any, in this turn.
   *
   * :param report: {version, passed, total, results, ...} from the Tester.
   * :return: {ok: true, roundEnded} or a refusal.
   */
  setReport(report, by = "tester") {
    const p = this.project;
    const v = this.currentVersion();
    if (!p || !v) return refuse("version", "There is no app version to test yet.");
    if (!report || typeof report !== "object" || !Array.isArray(report.results)
      || !Number.isInteger(report.passed) || !Number.isInteger(report.total)
      || report.passed < 0 || report.passed > report.total || report.total !== report.results.length) {
      return refuse("report", "The report must have whole passed and total counts and one result per check.");
    }
    if (report.version !== v.n) {
      return refuse("report", `The report is for version ${report.version}, but the current version is ${v.n}.`);
    }
    v.report = { ...structuredClone(report), checksRev: p.checksRev };
    const roundEnded = p.roundOpen;
    if (roundEnded) {
      p.roundOpen = false;
      p.lastRoundTurn = p.turn;
    }
    this.log(by, `Tested version ${v.n}: ${report.passed} of ${report.total} checks pass`, ["versions"]);
    this.commit();
    return { ok: true, roundEnded };
  }

  /**
   * Make an earlier version current. The next Round starts from it. A page button,
   * never an agent.
   *
   * :param n: The version number.
   * :return: {ok: true} or a refusal.
   */
  makeCurrent(n, by = "visitor") {
    const p = this.project;
    if (!p) return refuse("project", "There is no project yet.");
    if (!p.versions.some((v) => v.n === n)) return refuse("version", `There is no version ${n}.`);
    if (p.current === n) return { ok: true };
    p.current = n;
    p.roundOpen = false;
    this.log(by, `Made version ${n} current`, ["current"]);
    this.commit();
    return { ok: true };
  }

  /**
   * Keep what the App saved while the visitor used the Preview.
   *
   * :param data: An object of string keys to string values.
   * :return: {ok: true} or a refusal.
   */
  setPreviewData(data) {
    const p = this.project;
    if (!p) return refuse("project", "There is no project yet.");
    if (!data || typeof data !== "object" || Array.isArray(data)
      || !Object.values(data).every((value) => typeof value === "string")) {
      return refuse("previewData", "Saved app data must map names to text.");
    }
    if (JSON.stringify(data).length > ProjectStore.PREVIEW_DATA_MAX) {
      return refuse("previewData", "The app saved more than 64 KB; it was not kept.");
    }
    p.previewData = { ...data };
    this.commit();
    return { ok: true };
  }

  /**
   * Add an entry to the Activity log, keeping the last LOG_MAX. Text is shortened and
   * anything that looks like a key is removed.
   *
   * :param who: One of ACTORS, or an action name such as "website_run_tests".
   * :param what: What happened, in plain words.
   * :param changed: Names of the Project fields it changed.
   */
  log(who, what, changed = []) {
    const p = this.project;
    if (!p) return;
    const name = typeof who === "string" && /^[a-z_]{1,40}$/.test(who) ? who : "studio";
    let text = ProjectStore.redact(String(what ?? ""));
    if (text.length > ProjectStore.LOG_TEXT_MAX) text = text.slice(0, ProjectStore.LOG_TEXT_MAX - 1) + "…";
    p.log.push({ at: this.stamp(), who: name, what: text, changed: Array.isArray(changed) ? changed.filter((c) => typeof c === "string") : [] });
    if (p.log.length > ProjectStore.LOG_MAX) p.log.splice(0, p.log.length - ProjectStore.LOG_MAX);
  }

  /** Add a log entry and save. For the page and the trace wiring (task 11). */
  addLog(who, what, changed = []) {
    if (!this.project) return refuse("project", "There is no project yet.");
    this.log(who, what, changed);
    this.commit();
    return { ok: true };
  }

  /** Delete the Project from this browser. A page button, after a confirmation. */
  deleteProject() {
    this.project = null;
    try {
      this.storage?.removeItem(ProjectStore.STORAGE_KEY);
      this.saveError = null;
    } catch (error) {
      this.saveError = "This browser could not delete the saved project.";
    }
    this.dispatchEvent(new Event("change"));
    return { ok: true };
  }

  // Saving and loading

  /**
   * Read the saved Project.
   *
   * :return: The Project, or null when there is none or it cannot be read.
   */
  load() {
    let text = null;
    try {
      text = this.storage ? this.storage.getItem(ProjectStore.STORAGE_KEY) : null;
    } catch {
      this.saveError = "This browser could not read the saved project.";
      return null;
    }
    if (!text) return null;
    try {
      const p = JSON.parse(text);
      return ProjectStore.looksValid(p) ? p : null;
    } catch {
      return null;
    }
  }

  /** Save and tell listeners. A failed save keeps the Project for this tab only. */
  commit() {
    try {
      if (!this.storage) throw new Error("no storage");
      this.storage.setItem(ProjectStore.STORAGE_KEY, JSON.stringify(this.project));
      this.saveError = null;
    } catch {
      this.saveError = "This browser could not save the project. It works in this tab only.";
    }
    this.dispatchEvent(new Event("change"));
  }

  stamp() {
    return this.now().toISOString();
  }

  // Helpers

  static looksValid(p) {
    return !!p && typeof p === "object" && p.schema === ProjectStore.SCHEMA
      && typeof p.idea === "string" && Array.isArray(p.versions) && Array.isArray(p.checks)
      && Array.isArray(p.log) && Number.isInteger(p.turn) && Number.isInteger(p.roundsUsed);
  }

  /**
   * Remove anything that looks like an API key or token.
   *
   * :param text: Any text.
   * :return: The text with each such part replaced by "[removed]".
   */
  static redact(text) {
    let out = String(text);
    for (const pattern of ProjectStore.KEY_PATTERNS) out = out.replace(pattern, "[removed]");
    return out;
  }

  static cannotStore(step) {
    switch (step) {
      case "write_checks": return "Write the acceptance checks first.";
      case "confirm_checks": return "The visitor has not confirmed the checks yet. Show them and wait.";
      case "wait_for_visitor": return "A round already ended in this message. Report the results and wait for the visitor's next message.";
      case "done": return "The app passes every check. Nothing to fix.";
      case "round_limit": return "All rounds are used. Report what still fails.";
      default: return `No version can be saved in the ${step} step.`;
    }
  }
}

function refuse(field, reason) {
  return { ok: false, reason, field };
}
