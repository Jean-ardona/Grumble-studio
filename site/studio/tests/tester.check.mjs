// Browser tests for task 7: the Tester on known good and known broken Apps.
// Run from Grumble-studio/: node site/studio/tests/tester.check.mjs
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { openSite, Checks, SITE_DIR } from "./chrome.mjs";
import { CheckVocabulary } from "../js/check-vocabulary.js";

const fixture = (name) => readFileSync(join(SITE_DIR, "tests", "fixtures", name), "utf8");
const GOOD = fixture("good-todo.html");
const HOOKS = new Set(["order-form", "order-input", "priority", "add-order", "empty-hint", "order-list", "order-item", "done-box", "summary"]);

const add = (text) => [
  { do: "type", target: { label: "New order" }, text },
  { do: "click", target: { role: "button", name: "Add" } },
];

// Every step type, expectation type, target kind and role, all passing on the good App.
const GOOD_CHECKS = [
  { id: "a-add", title: "Adding an order puts it on the list", steps: add("Hammer"), expect: [
    { is: "countChange", target: { testid: "order-item" }, by: 1 },
    { is: "textContains", target: { testid: "order-list" }, text: "hammer" },
    { is: "valueEquals", target: { label: "New order" }, value: "" },
    { is: "absent", target: { text: "No orders yet." } },
  ] },
  // Runs after a-add: it passes only if a-add's saved order did not reach it.
  { id: "b-empty", title: "A new list is empty", steps: [], expect: [
    { is: "visible", target: { testid: "empty-hint" } },
    { is: "textEquals", target: { testid: "summary" }, text: " 0 OPEN " },
    { is: "count", target: { testid: "order-item" }, equals: 0 },
    { is: "exists", target: { role: "textbox", name: "New order" } },
    { is: "exists", target: { role: "link", name: "Back to the form" } },
  ] },
  { id: "c-enter", title: "Enter in the field adds the order", steps: [
    { do: "type", target: { testid: "order-input" }, text: "Nails" },
    { do: "press", target: { testid: "order-input" }, key: "Enter" },
  ], expect: [
    { is: "count", target: { testid: "order-item" }, equals: 1 },
    { is: "textContains", target: { testid: "order-item" }, text: "Nails" },
  ] },
  { id: "d-keep", title: "Orders survive a reload", steps: [...add("Hammer"), { do: "reload" }], expect: [
    { is: "count", target: { testid: "order-item" }, atLeast: 1 },
    { is: "textContains", target: { testid: "order-list" }, text: "Hammer" },
  ] },
  { id: "e-rush", title: "A rush order is marked", steps: [{ do: "select", target: { label: "Priority" }, value: "Rush" }, ...add("Glue")], expect: [
    { is: "textContains", target: { testid: "order-item" }, text: "(rush)" },
    { is: "valueEquals", target: { testid: "priority" }, value: "normal" },
  ] },
  { id: "f-done", title: "Ticking an order closes it", steps: [...add("Saw"), { do: "setChecked", target: { role: "checkbox", name: "Done" }, checked: true }, { do: "wait", ms: 100 }], expect: [
    { is: "checked", target: { testid: "done-box" }, checked: true },
    { is: "textEquals", target: { testid: "summary" }, text: "0 open" },
  ] },
  { id: "g-remove", title: "Removing an order takes it off", steps: [...add("Tape"), { do: "click", target: { role: "button", name: "Remove" } }], expect: [
    { is: "countChange", target: { testid: "order-item" }, by: 0 },
    { is: "exists", target: { text: "no orders yet" } },
  ] },
];

// Each expectation type and each step refusal failing on the good App, with what the
// report must say.
const FAILING = [
  [{ id: "w-exists", title: "t", steps: [], expect: [{ is: "exists", target: { text: "Invoices" } }] }, "[\"Invoices\"] is there", "no element matches [\"Invoices\"]"],
  [{ id: "w-absent", title: "t", steps: [], expect: [{ is: "absent", target: { testid: "empty-hint" } }] }, "no [empty-hint]", "1 item in [empty-hint]"],
  [{ id: "w-visible", title: "t", steps: add("Hammer"), expect: [{ is: "visible", target: { testid: "empty-hint" } }] }, "[empty-hint] is visible", "[empty-hint] is hidden or has no size"],
  [{ id: "w-contains", title: "t", steps: [], expect: [{ is: "textContains", target: { testid: "summary" }, text: "closed" }] }, "[summary] contains \"closed\"", "[summary] reads \"0 open\""],
  [{ id: "w-equals", title: "t", steps: [], expect: [{ is: "textEquals", target: { testid: "summary" }, text: "0" }] }, "[summary] reads \"0\"", "[summary] reads \"0 open\""],
  [{ id: "w-value", title: "t", steps: [{ do: "type", target: { label: "New order" }, text: "Hammer" }], expect: [{ is: "valueEquals", target: { label: "New order" }, value: "Nails" }] }, "[New order] value is \"Nails\"", "[New order] value is \"Hammer\""],
  [{ id: "w-count", title: "t", steps: [], expect: [{ is: "count", target: { testid: "order-item" }, equals: 2 }] }, "2 items in [order-item]", "0 items"],
  [{ id: "w-atleast", title: "t", steps: [], expect: [{ is: "count", target: { testid: "order-item" }, atLeast: 1 }] }, "at least 1 item in [order-item]", "0 items"],
  [{ id: "w-change", title: "t", steps: add("Hammer"), expect: [{ is: "countChange", target: { testid: "order-item" }, by: 2 }] }, "[order-item] count +2 (from 0 to 2)", "+1 (from 0 to 1)"],
  [{ id: "w-checked", title: "t", steps: add("Hammer"), expect: [{ is: "checked", target: { testid: "done-box" }, checked: true }] }, "[done-box] ticked", "[done-box] not ticked"],
  [{ id: "s-none", title: "t", steps: [{ do: "click", target: { role: "button", name: "Delete all" } }], expect: [{ is: "exists", target: { text: "x" } }] }, "step 1 (click [Delete all]) can run", "no element matches [Delete all]"],
  [{ id: "s-field", title: "t", steps: [{ do: "type", target: { role: "button", name: "Add" }, text: "x" }], expect: [{ is: "exists", target: { text: "x" } }] }, "step 1 (type \"x\" in [Add]) can run", "[Add] is not a text field"],
  [{ id: "s-option", title: "t", steps: [{ do: "select", target: { label: "Priority" }, value: "Urgent" }], expect: [{ is: "exists", target: { text: "x" } }] }, "step 1 (choose \"Urgent\" in [Priority]) can run", "[Priority] has no option \"Urgent\"; it offers \"Normal\", \"Rush\""],
  [{ id: "s-box", title: "t", steps: [{ do: "setChecked", target: { role: "button", name: "Add" }, checked: true }], expect: [{ is: "exists", target: { text: "x" } }] }, "step 1 (tick [Add]) can run", "[Add] is not a checkbox"],
];

const valid = (checks) => checks.map((c, i) => CheckVocabulary.validateCheck(c, `checks[${i}]`, HOOKS));
const good = valid(GOOD_CHECKS);

const c = new Checks();
const browser = await openSite({ port: 8096, devtools: 9341 });
const runTests = async (html, checks) => browser.evaluate(`(async () => {
  const { Tester } = await import('/js/tester.js');
  const t0 = performance.now();
  const report = await Tester.run({ html: ${JSON.stringify(html)}, version: 1, checks: ${JSON.stringify(checks)} });
  return { report, ms: Math.round(performance.now() - t0), leftover: document.querySelectorAll('iframe').length };
})()`, 120000);
const byId = (report) => Object.fromEntries(report.results.map((r) => [r.id, r]));
const failing = (report) => report.results.filter((r) => !r.pass).map((r) => r.id);
const without = (report) => JSON.stringify({ ...report, ranAt: null });
let exitCode = 1;

try {
  await browser.until("document.readyState === 'complete'");

  console.log("-- Good App --");
  const first = await runTests(GOOD, good);
  const r1 = first.report;
  c.check("every check passes on the good App", r1.passed === r1.total && r1.total === 12, `${r1.passed} of ${r1.total}; failing: ${JSON.stringify(r1.results.filter((r) => !r.pass))}`);
  c.check("report order: H1 to H5, then checks by id", r1.results.map((r) => r.id).join(",") === "H1,H2,H3,H4,H5,a-add,b-empty,c-enter,d-keep,e-rush,f-done,g-remove");
  c.check("report has version, ranAt and kinds", r1.version === 1 && !Number.isNaN(Date.parse(r1.ranAt)) && r1.results[0].kind === "health" && r1.results[5].kind === "acceptance");
  c.check("one check's saved data never reaches the next (b-empty after a-add)", byId(r1)["b-empty"].pass);
  c.check("no test frame is left on the page", first.leftover === 0);
  note(`good App tested in ${first.ms} ms`);
  const second = await runTests(GOOD, good);
  c.check("two runs give the same report", without(second.report) === without(r1));

  console.log("\n-- Each expectation and step can fail, with expected and seen --");
  const wrongChecks = valid(FAILING.map(([check]) => check));
  const wrong = (await runTests(GOOD, wrongChecks)).report;
  const w = byId(wrong);
  for (const [check, expected, seen] of FAILING) {
    const r = w[check.id];
    c.check(`${check.id} fails as it should`, r && !r.pass && r.expected === expected && r.seen === seen && typeof r.steps === "string",
      r ? `expected ${JSON.stringify(r.expected)}, seen ${JSON.stringify(r.seen)}` : "missing");
  }
  c.check("a failure gives the steps that reproduce it", w["w-change"].steps === "type \"Hammer\" in [New order] · click [Add]", w["w-change"].steps);
  c.check("health checks still pass beside failing checks", ["H1", "H2", "H3", "H4", "H5"].every((id) => w[id].pass));

  console.log("\n-- Broken Apps --");
  const cases = [
    ["throws.html", ["H2"], (b) => b.H2.seen === `line ${fixture("throws.html").split("\n").findIndex((l) => l.includes("orders.missing.method()")) + 1}: Uncaught TypeError: Cannot read properties of undefined (reading 'method')` && b.H2.steps === "while loading"],
    ["fetches.html", ["H3"], (b) => /example\.com/.test(b.H3.seen) && /connect-src/.test(b.H3.seen)],
    ["wide.html", ["H4"], (b) => /scrolls sideways/.test(b.H4.seen)],
    ["missing-hook.html", ["a-add", "d-keep"], (b) => b["a-add"].seen === "no element matches [order-list]"],
    ["no-save.html", ["d-keep"], (b) => b["d-keep"].expected === "at least 1 item in [order-item]" && b["d-keep"].seen === "0 items"],
  ];
  for (const [name, expectFailing, detail] of cases) {
    const report = (await runTests(fixture(name), good)).report;
    const b = byId(report);
    c.check(`${name}: exactly ${expectFailing.join(", ")} fail`, JSON.stringify(failing(report)) === JSON.stringify(expectFailing), JSON.stringify(failing(report)));
    c.check(`${name}: the report says why`, detail(b), JSON.stringify(expectFailing.map((id) => b[id])));
  }

  const loop = await runTests(fixture("loop.html"), good);
  const lb = byId(loop.report);
  c.check("loop.html: H1 fails as not loading", !lb.H1.pass && /did not finish loading/.test(lb.H1.seen), lb.H1.seen);
  c.check("loop.html: every Acceptance check fails as not run", good.every((ch) => !lb[ch.id].pass && /not run/.test(lb[ch.id].seen)));
  c.check("loop.html: the Tester ends in a few seconds and removes its frames", loop.ms < 10000 && loop.leftover === 0, `${loop.ms} ms`);

  const big = GOOD.replace("</body>", `<!--${"x".repeat(61440)}-->\n</body>`);
  const bigReport = byId((await runTests(big, good)).report);
  c.check("an App over 60 KB fails H5 only", !bigReport.H5.pass && /bytes/.test(bigReport.H5.seen) && ["H1", "H2", "H3", "H4"].every((id) => bigReport[id].pass));

  const blank = "<!doctype html><html lang=\"en\"><head><title>Blank</title></head><body></body></html>";
  const blankReport = byId((await runTests(blank, good)).report);
  c.check("an empty page fails H1", !blankReport.H1.pass && blankReport.H1.seen === "an empty page", blankReport.H1.seen);

  console.log("\n-- Timeout --");
  const freezer = GOOD.replace("</form>", "</form>\n<button type=\"button\" onclick=\"for (;;) {}\">Freeze</button>");
  const freezeCheck = valid([{ id: "a-freeze", title: "Freeze", steps: [{ do: "click", target: { role: "button", name: "Freeze" } }], expect: [{ is: "exists", target: { text: "x" } }] }]);
  const frozen = await runTests(freezer, [...freezeCheck, ...good]);
  const fb = byId(frozen.report);
  c.check("a check that hangs fails as \"timed out\"", !fb["a-freeze"].pass && fb["a-freeze"].seen === "timed out", fb["a-freeze"].seen);
  c.check("the next checks still run and pass", good.every((ch) => fb[ch.id].pass), JSON.stringify(failing(frozen.report)));
  c.check("the hung check took about 5 s", frozen.ms >= 5000 && frozen.ms < 15000 && frozen.leftover === 0, `${frozen.ms} ms`);

  console.log("\n-- The run_tests action in the page --");
  const action = await browser.evaluate(`(async () => {
    const { SiteActions } = await import('/site-actions.js');
    const s = window.__studio.store;
    s.create("A to-do list for my hardware shop's orders");
    s.beginTurn();
    s.setChecks(${JSON.stringify([...HOOKS])}, ${JSON.stringify(good.slice(1, 4))});
    s.confirmChecks();
    s.addVersion(${JSON.stringify(fixture("no-save.html"))}, "First version");
    const first = await SiteActions.runTests();
    const again = await SiteActions.runTests();
    return { first, again, step: s.nextStep(), stored: s.currentReport() && s.currentReport().passed, round: s.get().roundsUsed };
  })()`, 60000);
  c.check("run_tests stores the report in the page's store", action.first.ok && action.stored === action.first.passed && action.first.total === 8 && action.first.passed === 7, JSON.stringify(action.first).slice(0, 200));
  c.check("run_tests ends the Round: next step is wait_for_visitor", action.first.next_step === "wait_for_visitor" && action.step === "wait_for_visitor", action.step);
  c.check("run_tests gives the failure with steps, expected and seen", action.first.failures.length === 1 && action.first.failures[0].id === "d-keep" && action.first.failures.every((f) => f.steps && f.expected && f.seen));
  c.check("a second run_tests reuses the stored report", action.again.already_tested === true && action.again.passed === action.first.passed);

  const pageErrors = browser.logs.filter((l) => l.startsWith("exception"));
  c.check("no uncaught exception in the Studio page", pageErrors.length === 0, pageErrors.join(" | "));
  exitCode = c.summary();
} catch (error) {
  console.error("Check stopped:", error.stack || error.message);
  for (const line of browser.logs) console.error(line);
} finally {
  await browser.close();
  process.exit(exitCode);
}

function note(text) { console.log(`INFO  ${text}`); }
