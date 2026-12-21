// The Tester: plain code that runs the Health checks and the Acceptance checks on one App
// version and builds the Test report. See design.md "Tester". Pass or fail is decided
// here, never by a model.

import { PreviewHost } from "./preview-host.js";
import { CheckVocabulary } from "./check-vocabulary.js";
import { AppValidator } from "./app-validator.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const low = (s) => String(s ?? "").replace(/\s+/g, " ").trim().toLowerCase();
const items = (n) => `${n} ${n === 1 ? "item" : "items"}`;

/** The Health checks, in report order. */
export const HEALTH = [
  { id: "H1", title: "The page loads and shows content" },
  { id: "H2", title: "No uncaught error" },
  { id: "H3", title: "No network request" },
  { id: "H4", title: "No horizontal scroll at 390 px" },
  { id: "H5", title: "At most 60 KB" },
];

/**
 * Runs every check on one App version in fresh off-screen frames.
 */
export class Tester {
  static LOAD_MS = 3000;       // H1: the page loads within 3 s
  static CHECK_MS = 5000;      // an Acceptance check that takes longer fails as "timed out"
  static SETTLE_MS = 100;      // after load, before measuring
  static STEP_PAUSE_MS = 50;   // after each step, so the App can update
  static DESKTOP = [1280, 760];
  static PHONE = [390, 844];

  /**
   * Test one App version.
   *
   * :param options.html: The App's HTML.
   * :param options.version: The version number, copied into the report.
   * :param options.checks: Acceptance checks the Check vocabulary accepted.
   * :param options.parent: Where to put the off-screen frames; document.body by default.
   * :param options.now: Returns the time for ranAt. For tests.
   * :return: The Test report: {version, ranAt, passed, total, results}.
   */
  static async run({ html, version, checks = [], parent = document.body, now = () => new Date() }) {
    const box = document.createElement("div");
    box.setAttribute("aria-hidden", "true");
    // Off screen but laid out: display none would give the App no layout.
    box.style.cssText = "position:fixed;left:-10000px;top:0;width:0;height:0;overflow:visible;pointer-events:none";
    parent.appendChild(box);
    const run = { box, errors: [], violations: [] };
    try {
      const health = {};

      // H1, and what happens while loading, at desktop size.
      const load = await Tester.open(run, html, {}, Tester.DESKTOP, "while loading");
      if (!load.frame) {
        health.H1 = Tester.fail("load the page", "it loads within 3 s and shows content", "it did not finish loading within 3 s");
      } else {
        const m = await load.frame.request("measure", {}, 2000);
        health.H1 = m.content ? { pass: true }
          : Tester.fail("load the page", "visible text or an element with a size", m.timeout ? "the page stopped answering" : "an empty page");
        Tester.close(run, load.frame);
      }

      // H4 at phone width.
      if (health.H1.pass) {
        const phone = await Tester.open(run, html, {}, Tester.PHONE, "while loading at 390 px");
        const m = phone.frame ? await phone.frame.request("measure", {}, 2000) : { timeout: true };
        health.H4 = m.timeout ? Tester.fail("load the page at 390 px wide", "no horizontal scroll", "the page stopped answering")
          : m.scrollWidth <= m.clientWidth + 1 ? { pass: true }
            : Tester.fail("load the page at 390 px wide", "the page is at most 390 px wide", `the page is ${m.scrollWidth} px wide, so it scrolls sideways`);
        if (phone.frame) Tester.close(run, phone.frame);
      } else {
        health.H4 = Tester.fail("load the page at 390 px wide", "no horizontal scroll", "not measured: the page did not load (H1)");
      }

      // Acceptance checks, by id, each in its own fresh frame with empty storage.
      const ordered = [...checks].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
      const acceptance = [];
      for (const check of ordered) {
        const result = health.H1.pass
          ? await Tester.runCheck(run, html, check)
          : { pass: false, expected: "the check runs", seen: "not run: the page did not load (H1)" };
        acceptance.push({ id: check.id, kind: "acceptance", title: check.title, pass: result.pass,
          ...(result.pass ? {} : { steps: Tester.stepsLine(check), expected: result.expected, seen: result.seen }) });
      }

      const firstError = run.errors[0];
      health.H2 = firstError
        ? Tester.fail(firstError.when, "no uncaught error", `${firstError.line ? `line ${firstError.line}: ` : ""}${firstError.message}`)
        : { pass: true };
      const firstBlocked = run.violations[0];
      health.H3 = firstBlocked
        ? Tester.fail(firstBlocked.when, "no network request", `the App tried to load ${firstBlocked.blocked || "a file"} (${firstBlocked.directive} blocked)`)
        : { pass: true };
      const bytes = AppValidator.byteLength(html);
      health.H5 = bytes <= AppValidator.MAX_BYTES ? { pass: true }
        : Tester.fail("measure the HTML", "at most 61440 bytes (60 KB)", `${bytes} bytes`);

      const results = [
        ...HEALTH.map(({ id, title }) => ({ id, kind: "health", title, ...health[id] })),
        ...acceptance,
      ];
      return {
        version,
        ranAt: now().toISOString(),
        passed: results.filter((r) => r.pass).length,
        total: results.length,
        results,
      };
    } finally {
      box.remove();
    }
  }

  static fail(steps, expected, seen) {
    return { pass: false, steps, expected, seen };
  }

  /**
   * Open a test frame and wait for its harness.
   *
   * :return: {frame} when it is ready, or {frame: null} when it did not load in time.
   */
  static async open(run, html, storage, [width, height], when) {
    const frame = PreviewHost.createFrame({ html, parent: run.box, storage, test: true, width, height, title: "Test frame", readyTimeoutMs: Tester.LOAD_MS });
    frame.when = when;
    const ready = await frame.ready;
    if (!ready.ok) {
      Tester.close(run, frame);
      return { frame: null };
    }
    await sleep(Tester.SETTLE_MS);
    return { frame };
  }

  /** Remove a frame, keeping its errors and blocked requests for H2 and H3. */
  static close(run, frame) {
    for (const e of frame.errors) run.errors.push({ ...e, when: frame.when });
    for (const v of frame.violations) run.violations.push({ ...v, when: frame.when });
    frame.errors = [];
    frame.violations = [];
    frame.remove();
  }

  /**
   * Run one Acceptance check within CHECK_MS.
   *
   * :return: {pass} or {pass: false, expected, seen}.
   */
  static async runCheck(run, html, check) {
    const state = { frame: null, stopped: false };
    const when = `during the check "${check.id}"`;
    let timer;
    const timeout = new Promise((resolve) => {
      timer = setTimeout(() => {
        state.stopped = true;
        resolve({ pass: false, expected: "the check finishes within 5 s", seen: "timed out" });
      }, Tester.CHECK_MS);
    });
    const work = (async () => {
      const opened = await Tester.open(run, html, {}, Tester.DESKTOP, when);
      if (state.stopped) {
        if (opened.frame) Tester.close(run, opened.frame);
        return null;
      }
      state.frame = opened.frame;
      if (!state.frame) return { pass: false, expected: "the page loads", seen: "timed out" };

      // Counts before the steps, for countChange.
      const changeTargets = check.expect.filter((e) => e.is === "countChange").map((e) => e.target);
      const before = changeTargets.length ? await Tester.inspect(state.frame, changeTargets) : [];
      if (before === null) return Tester.stoppedAnswering();

      for (const [i, step] of check.steps.entries()) {
        if (state.stopped) return null;
        const failed = await Tester.runStep(run, html, state, step, i, when);
        if (failed) return failed;
        await sleep(Tester.STEP_PAUSE_MS);
      }
      if (state.stopped) return null;

      const after = await Tester.inspect(state.frame, check.expect.map((e) => e.target));
      if (after === null) return Tester.stoppedAnswering();
      let changeIndex = 0;
      for (const [i, exp] of check.expect.entries()) {
        const was = exp.is === "countChange" ? before[changeIndex++].count : null;
        const outcome = Tester.evaluate(exp, after[i], was);
        if (!outcome.pass) return outcome;
      }
      return { pass: true };
    })();
    const result = await Promise.race([work, timeout]);
    clearTimeout(timer);
    state.stopped = true;
    if (state.frame) Tester.close(run, state.frame);
    return result;
  }

  static stoppedAnswering() {
    return { pass: false, expected: "the page keeps answering", seen: "timed out" };
  }

  /** :return: The inspect results, or null when the frame stopped answering. */
  static async inspect(frame, targets) {
    const r = await frame.request("inspect", { targets }, Tester.CHECK_MS);
    return r.timeout || r.error ? null : r.results;
  }

  /**
   * Run one step. reload and wait are done here; the others by the harness.
   *
   * :return: null when the step ran, or the check's failure.
   */
  static async runStep(run, html, state, step, i, when) {
    const where = `step ${i + 1} (${CheckVocabulary.describeStep(step)})`;
    if (step.do === "wait") {
      await sleep(step.ms);
      return null;
    }
    if (step.do === "reload") {
      const saved = await state.frame.request("storage", {}, Tester.CHECK_MS);
      if (saved.timeout || saved.error) return Tester.stoppedAnswering();
      Tester.close(run, state.frame);
      state.frame = null;
      if (state.stopped) return null;
      const opened = await Tester.open(run, html, saved.data, Tester.DESKTOP, when);
      if (state.stopped) {
        if (opened.frame) Tester.close(run, opened.frame);
        return null;
      }
      state.frame = opened.frame;
      return state.frame ? null : { pass: false, expected: `the page loads again at ${where}`, seen: "timed out" };
    }
    const r = await state.frame.request("step", { step }, Tester.CHECK_MS);
    if (r.timeout) return Tester.stoppedAnswering();
    if (r.ok) return null;
    const t = CheckVocabulary.describeTarget(step.target);
    const seen = {
      none: `no element matches ${t}`,
      "not-field": `${t} is not a text field`,
      "not-select": `${t} is not a list to choose from`,
      "not-checkbox": `${t} is not a checkbox`,
      "no-option": `${t} has no option ${JSON.stringify(step.value)}${r.options ? `; it offers ${r.options.map((o) => JSON.stringify(o)).join(", ")}` : ""}`,
    }[r.code] || `the step could not run${r.error ? `: ${r.error}` : ""}`;
    return { pass: false, expected: `${where} can run`, seen };
  }

  /**
   * Decide one expectation from what the harness saw.
   *
   * :param exp: The expectation.
   * :param found: {count, first} for its target, after the steps.
   * :param before: For countChange, the count before the steps.
   * :return: {pass} or {pass: false, expected, seen}.
   */
  static evaluate(exp, found, before) {
    const t = CheckVocabulary.describeTarget(exp.target);
    const first = found.first;
    const none = `no element matches ${t}`;
    const fail = (expected, seen) => ({ pass: false, expected, seen });
    switch (exp.is) {
      case "exists":
        return found.count > 0 ? { pass: true } : fail(`${t} is there`, none);
      case "absent":
        return found.count === 0 ? { pass: true } : fail(`no ${t}`, `${items(found.count)} in ${t}`);
      case "visible":
        if (!first) return fail(`${t} is visible`, none);
        return first.visible ? { pass: true } : fail(`${t} is visible`, `${t} is hidden or has no size`);
      case "textContains":
        if (!first) return fail(`${t} contains ${JSON.stringify(exp.text)}`, none);
        return low(first.text).includes(low(exp.text)) ? { pass: true }
          : fail(`${t} contains ${JSON.stringify(exp.text)}`, `${t} reads ${JSON.stringify(first.text)}`);
      case "textEquals":
        if (!first) return fail(`${t} reads ${JSON.stringify(exp.text)}`, none);
        return low(first.text) === low(exp.text) ? { pass: true }
          : fail(`${t} reads ${JSON.stringify(exp.text)}`, `${t} reads ${JSON.stringify(first.text)}`);
      case "valueEquals":
        if (!first) return fail(`${t} value is ${JSON.stringify(exp.value)}`, none);
        if (first.value === null) return fail(`${t} value is ${JSON.stringify(exp.value)}`, `${t} has no value`);
        return first.value.trim() === exp.value.trim() ? { pass: true }
          : fail(`${t} value is ${JSON.stringify(exp.value)}`, `${t} value is ${JSON.stringify(first.value)}`);
      case "count":
        if ("equals" in exp) {
          return found.count === exp.equals ? { pass: true } : fail(`${items(exp.equals)} in ${t}`, items(found.count));
        }
        return found.count >= exp.atLeast ? { pass: true } : fail(`at least ${items(exp.atLeast)} in ${t}`, items(found.count));
      case "countChange": {
        const change = found.count - before;
        const sign = (n) => (n > 0 ? `+${n}` : String(n));
        return change === exp.by ? { pass: true }
          : fail(`${t} count ${sign(exp.by)} (from ${before} to ${before + exp.by})`, `${sign(change)} (from ${before} to ${found.count})`);
      }
      case "checked":
        if (!first) return fail(`${t} ${exp.checked ? "ticked" : "not ticked"}`, none);
        return first.checked === exp.checked ? { pass: true }
          : fail(`${t} ${exp.checked ? "ticked" : "not ticked"}`, `${t} ${first.checked ? "ticked" : "not ticked"}`);
      default:
        return fail("a known expectation", `unknown expectation ${JSON.stringify(exp.is)}`);
    }
  }

  /** The steps of a check, as in its plain line. */
  static stepsLine(check) {
    return check.steps.length ? check.steps.map(CheckVocabulary.describeStep).join(" · ") : "load the page";
  }
}
