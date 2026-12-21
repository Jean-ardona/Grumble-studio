// Unit tests for js/project-store.js. Run from Grumble-studio/: node --test site/studio/tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import { ProjectStore } from "../js/project-store.js";

class MemoryStorage {
  constructor() { this.map = new Map(); }
  getItem(k) { return this.map.has(k) ? this.map.get(k) : null; }
  setItem(k, v) { this.map.set(k, String(v)); }
  removeItem(k) { this.map.delete(k); }
}

const IDEA = "A to-do list for my hardware shop's orders";
const HOOKS = ["order-input", "order-item"];
const CHECKS = [
  { id: "add", title: "Adding works", steps: [{ do: "type", target: { testid: "order-input" }, text: "Hammer" }, { do: "press", target: { testid: "order-input" }, key: "Enter" }], expect: [{ is: "countChange", target: { testid: "order-item" }, by: 1 }] },
  { id: "empty", title: "Starts empty", steps: [], expect: [{ is: "count", target: { testid: "order-item" }, equals: 0 }] },
  { id: "keep", title: "Keeps orders", steps: [{ do: "reload" }], expect: [{ is: "exists", target: { testid: "order-input" } }] },
];
const app = (label = "v") => `<!doctype html><html lang="en"><head><title>${label}</title></head><body><input data-testid="order-input"></body></html>`;
const report = (version, passed, total = 3) => ({
  version, ranAt: "2027-03-15T10:00:00.000Z", passed, total,
  results: Array.from({ length: total }, (_, i) => ({ id: `c${i}`, kind: "acceptance", title: `Check ${i}`, pass: i < passed })),
});

function makeStore(storage = new MemoryStorage()) {
  let t = Date.parse("2027-03-15T10:00:00Z");
  return new ProjectStore({ storage, now: () => new Date((t += 1000)), random: () => 0.5 });
}

/** A store in the step named, through the real transitions. */
function storeAt(step) {
  const s = makeStore();
  if (step === "no_project") return s;
  s.create(IDEA);
  s.beginTurn();
  if (step === "write_checks") return s;
  assert.equal(s.setChecks(HOOKS, CHECKS).ok, true);
  if (step === "confirm_checks") return s;
  assert.equal(s.confirmChecks().ok, true);
  if (step === "write_app") return s;
  assert.equal(s.addVersion(app("1"), "First version").ok, true);
  if (step === "run_tests") return s;
  if (step === "done") { s.setReport(report(1, 3)); return s; }
  s.setReport(report(1, 1));
  if (step === "wait_for_visitor") return s;
  s.beginTurn();
  if (step === "fix_app") return s;
  for (let round = 2; round <= 3; round++) {
    assert.equal(s.addVersion(app(String(round)), `Fix ${round}`).ok, true);
    s.setReport(report(round, 2));
    s.beginTurn();
  }
  return s; // round_limit
}

const STEPS = ["no_project", "write_checks", "confirm_checks", "write_app", "run_tests", "fix_app", "wait_for_visitor", "done", "round_limit"];

for (const step of STEPS) {
  test(`next_step: ${step}`, () => {
    assert.equal(storeAt(step).nextStep(), step);
  });
}

test("a Round cannot start in the turn where one ended", () => {
  const s = storeAt("wait_for_visitor");
  const before = JSON.stringify(s.get());
  const r = s.addVersion(app("2"), "Fix");
  assert.equal(r.ok, false);
  assert.equal(r.field, "step");
  assert.match(r.reason, /already ended in this message/);
  assert.equal(JSON.stringify(s.get()), before, "a refusal changes nothing");
  s.beginTurn();
  assert.equal(s.nextStep(), "fix_app");
  const ok = s.addVersion(app("2"), "Fix");
  assert.deepEqual([ok.ok, ok.version, ok.round], [true, 2, 2]);
  assert.equal(s.roundLabel(), "Round 2 of 3");
});

test("a Round that is not tested yet resumes from run_tests on the next message", () => {
  const s = storeAt("run_tests");
  s.beginTurn(); // the turn stopped before run_tests; the visitor sends another message
  assert.equal(s.nextStep(), "run_tests");
  assert.equal(s.get().roundsUsed, 1);
  assert.equal(s.setReport(report(1, 1)).roundEnded, true);
  assert.equal(s.nextStep(), "wait_for_visitor");
});

test("versions stored before the tests run stay in the same Round", () => {
  const s = storeAt("run_tests");
  const r = s.addVersion(app("1b"), "Fixed a typo before testing");
  assert.deepEqual([r.ok, r.version, r.round], [true, 2, 1]);
  assert.equal(s.get().roundsUsed, 1);
  assert.equal(s.currentVersion().n, 2);
});

test("confirm works only in confirm_checks", () => {
  for (const step of STEPS.filter((x) => x !== "confirm_checks")) {
    const s = storeAt(step);
    const before = JSON.stringify(s.get());
    const r = s.confirmChecks();
    assert.equal(r.ok, false, step);
    assert.equal(r.field, "confirm");
    assert.equal(JSON.stringify(s.get()), before, `${step}: a refusal changes nothing`);
  }
  const s = storeAt("confirm_checks");
  assert.equal(s.confirmChecks().ok, true);
  assert.equal(s.nextStep(), "write_app");
});

test("versions are refused before the checks are confirmed", () => {
  for (const step of ["write_checks", "confirm_checks"]) {
    const r = storeAt(step).addVersion(app(), "First");
    assert.equal(r.ok, false, step);
  }
  assert.equal(makeStore().addVersion(app(), "First").ok, false);
});

test("the round limit stops new Rounds, in later turns too", () => {
  const s = storeAt("round_limit");
  assert.equal(s.get().roundsUsed, 3);
  assert.equal(s.roundLabel(), "Round 3 of 3");
  s.beginTurn();
  assert.equal(s.nextStep(), "round_limit");
  const r = s.addVersion(app("4"), "One more try");
  assert.equal(r.ok, false);
  assert.match(r.reason, /All rounds are used/);
});

test("a passing report means done, and nothing more is stored", () => {
  const s = storeAt("done");
  s.beginTurn();
  assert.equal(s.nextStep(), "done");
  assert.equal(s.addVersion(app("2"), "More").ok, false);
});

test("making an earlier version current: the next Round starts from it", () => {
  const s = storeAt("fix_app");
  s.addVersion(app("2"), "Fix 2");
  s.setReport(report(2, 0));
  s.beginTurn();
  assert.equal(s.makeCurrent(1).ok, true);
  assert.equal(s.currentVersion().n, 1);
  assert.equal(s.currentReport().passed, 1, "version 1 keeps its own report");
  assert.equal(s.nextStep(), "fix_app");
  const r = s.addVersion(app("3"), "Fix from version 1");
  assert.deepEqual([r.version, r.round], [3, 3]);
  assert.equal(s.get().versions.length, 3, "every version is kept");
  assert.equal(s.makeCurrent(9).ok, false);
  assert.ok(s.get().log.some((e) => e.who === "visitor" && e.what === "Made version 1 current"));
});

test("new checks need a new confirmation, and old reports stop counting", () => {
  const s = storeAt("wait_for_visitor");
  s.beginTurn();
  const changed = [...CHECKS, { id: "more", title: "Has a title", steps: [], expect: [{ is: "exists", target: { text: "Orders" } }] }];
  assert.equal(s.setChecks(HOOKS, changed).ok, true);
  assert.equal(s.nextStep(), "confirm_checks");
  s.confirmChecks();
  assert.equal(s.currentReport(), null);
  assert.equal(s.nextStep(), "run_tests");
  const r = s.setReport(report(1, 4, 4));
  assert.equal(r.roundEnded, false, "a retest is not a Round");
  assert.equal(s.get().roundsUsed, 1);
  assert.equal(s.nextStep(), "done");
});

test("storing a fix when the old report no longer counts starts a Round", () => {
  const s = storeAt("wait_for_visitor");
  s.beginTurn();
  s.setChecks(HOOKS, CHECKS);
  s.confirmChecks();
  assert.equal(s.nextStep(), "run_tests");
  const r = s.addVersion(app("2"), "Rewrote for the new checks");
  assert.deepEqual([r.ok, r.round], [true, 2]);
  assert.equal(s.get().roundOpen, true);
});

test("with no Round open, a fix still cannot start a Round in the turn one ended", () => {
  const s = storeAt("wait_for_visitor");
  s.setChecks(HOOKS, CHECKS); // same turn: the visitor asked for a change
  s.confirmChecks();
  assert.equal(s.nextStep(), "run_tests");
  const r = s.addVersion(app("2"), "Rewrite");
  assert.equal(r.ok, false);
  assert.match(r.reason, /already ended in this message/);
  assert.equal(s.get().roundsUsed, 1);
});

test("with no Round open, a fix cannot pass the round limit", () => {
  const s = storeAt("round_limit");
  s.setChecks(HOOKS, CHECKS);
  s.confirmChecks();
  assert.equal(s.nextStep(), "run_tests");
  const r = s.addVersion(app("4"), "Rewrite");
  assert.equal(r.ok, false);
  assert.match(r.reason, /All rounds are used/);
});

test("a Project keeps at most 20 versions", () => {
  const s = storeAt("write_app");
  for (let i = 1; i <= 20; i++) assert.equal(s.addVersion(app(String(i)), `Version ${i}`).ok, true);
  const r = s.addVersion(app("21"), "One too many");
  assert.equal(r.ok, false);
  assert.match(r.reason, /20 versions/);
});

test("bad checks are refused with their path, and change nothing", () => {
  const s = storeAt("write_checks");
  const before = JSON.stringify(s.get());
  const r = s.setChecks(HOOKS, CHECKS.slice(0, 2));
  assert.deepEqual([r.ok, r.field], [false, "checks"]);
  assert.equal(JSON.stringify(s.get()), before);
  assert.equal(makeStore().setChecks(HOOKS, CHECKS).ok, false);
});

test("an App the validator refuses is not stored", () => {
  const s = storeAt("write_app");
  const r = s.addVersion(app().replace("<body>", "<body><script>fetch('/x')</script>"), "First");
  assert.equal(r.ok, false);
  assert.equal(r.field, "html");
  assert.equal(s.get().versions.length, 0);
  assert.equal(s.get().roundsUsed, 0, "a refused App starts no Round");
  assert.equal(s.nextStep(), "write_app");
});

test("summaries are checked", () => {
  const s = storeAt("write_app");
  for (const summary of [undefined, "", "   ", "x".repeat(141), 5]) {
    assert.equal(s.addVersion(app(), summary).field, "summary");
  }
  assert.equal(s.addVersion(app(), "x".repeat(140)).ok, true);
});

test("reports are checked", () => {
  const s = storeAt("run_tests");
  assert.equal(s.setReport(null).ok, false);
  assert.equal(s.setReport({ ...report(1, 1), passed: 4 }).ok, false);
  assert.equal(s.setReport({ ...report(1, 1), total: 2 }).ok, false);
  assert.match(s.setReport(report(2, 1)).reason, /current version is 1/);
  assert.equal(storeAt("write_app").setReport(report(1, 1)).ok, false);
  assert.equal(s.get().roundOpen, true, "refused reports end no Round");
});

test("ideas must have 10 to 500 characters", () => {
  const s = makeStore();
  assert.equal(s.create("Too short").field, "idea");
  assert.equal(s.create("x".repeat(501)).field, "idea");
  assert.equal(s.create(42).field, "idea");
  assert.equal(s.get(), null);
  assert.equal(s.create("  " + "x".repeat(10) + "  ").ok, true);
  assert.equal(s.create("x".repeat(500)).ok, true);
});

test("a new idea replaces the Project", () => {
  const s = storeAt("fix_app");
  s.create("A packing list for camping trips");
  assert.equal(s.nextStep(), "write_checks");
  assert.equal(s.get().versions.length, 0);
});

test("a reload keeps the Project", () => {
  const storage = new MemoryStorage();
  const s = makeStore(storage);
  s.create(IDEA);
  s.beginTurn();
  s.setChecks(HOOKS, CHECKS);
  s.confirmChecks();
  s.addVersion(app(), "First version");
  s.setReport(report(1, 2));
  s.setPreviewData({ orders: "[\"Hammer\"]" });
  const again = makeStore(storage);
  assert.deepEqual(again.get(), s.get());
  assert.equal(again.nextStep(), "wait_for_visitor");
  again.beginTurn();
  assert.equal(again.nextStep(), "fix_app", "the turn number survives the reload");
  assert.deepEqual(again.get().previewData, { orders: "[\"Hammer\"]" });
  assert.ok(storage.getItem("grumble.project.v1"));
});

test("deleting the Project removes it from storage", () => {
  const storage = new MemoryStorage();
  const s = makeStore(storage);
  s.create(IDEA);
  s.deleteProject();
  assert.equal(s.get(), null);
  assert.equal(storage.getItem("grumble.project.v1"), null);
  assert.equal(makeStore(storage).get(), null);
});

test("nothing stored contains a key-like string", () => {
  // Fake keys, built at run time so no file holds a string shaped like a real key.
  const keys = [
    ["AIza", "SyD3x4mpl3K3yV4lu3F0rT3st1ng0nly12"].join(""),
    ["sk-", "proj-abcDEF1234567890ghijKLMN"].join(""),
    ["sk-", "or-v1-0123456789abcdef0123456789abcdef"].join(""),
    ["ghp", "_ABCDEFGHIJKLMNOP1234567890"].join(""),
  ];
  const storage = new MemoryStorage();
  const s = makeStore(storage);
  s.create(`My key is ${keys[0]}, build me a to-do list`);
  s.beginTurn();
  s.setChecks(HOOKS, CHECKS);
  s.confirmChecks();
  s.addVersion(app(), `Uses ${keys[1]}`);
  s.addLog("studio_lead", `Called with Bearer ${keys[2]} and ${keys[3]}`);
  s.addLog("developer", "token a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8");
  const saved = storage.getItem("grumble.project.v1");
  for (const key of keys) assert.ok(!saved.includes(key), `${key.slice(0, 8)}… is stored`);
  assert.ok(!saved.includes("a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8"));
  assert.match(s.get().idea, /\[removed\]/);
});

test("ordinary text is not taken for a key", () => {
  const s = makeStore();
  s.create("A checklist for opening-and-closing-the-shop-every-morning");
  assert.equal(s.get().idea, "A checklist for opening-and-closing-the-shop-every-morning");
});

test("the log keeps the last 200 entries, with short texts", () => {
  const s = makeStore();
  s.create(IDEA);
  for (let i = 0; i < 250; i++) s.addLog("developer", `Step ${i}`);
  const log = s.get().log;
  assert.equal(log.length, 200);
  assert.equal(log[0].what, "Step 50");
  assert.equal(log[199].what, "Step 249");
  s.addLog("developer", "y".repeat(1000));
  assert.equal(s.get().log.at(-1).what.length, 300);
  s.addLog("not a name!", "x");
  assert.equal(s.get().log.at(-1).who, "studio");
});

test("log entries say who, when and which data changed", () => {
  const s = storeAt("run_tests");
  const saved = s.get().log.find((e) => e.what.startsWith("Saved version 1"));
  assert.equal(saved.who, "developer");
  assert.deepEqual(saved.changed, ["versions", "current"]);
  assert.match(saved.what, /^Saved version 1 \(0\.1 KB\), starting round 1: First version$/);
  assert.match(saved.at, /^2027-03-15T10:00:\d\d\.000Z$/);
  assert.ok(!JSON.stringify(s.get().log).includes("<!doctype"), "the log holds no App HTML");
});

test("saved app data must map names to text", () => {
  const s = makeStore();
  assert.equal(s.setPreviewData({}).ok, false, "no project yet");
  s.create(IDEA);
  assert.equal(s.setPreviewData({ n: 1 }).ok, false);
  assert.equal(s.setPreviewData([]).ok, false);
  assert.equal(s.setPreviewData({ big: "x".repeat(70000) }).ok, false);
  assert.equal(s.setPreviewData({ orders: "[]" }).ok, true);
});

test("a storage that fails keeps the Project for the tab, and says so", () => {
  const broken = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("full"); }, removeItem() {} };
  const s = makeStore(broken);
  assert.equal(s.get(), null);
  assert.equal(s.create(IDEA).ok, true);
  assert.match(s.saveError, /could not save/);
  assert.equal(s.nextStep(), "write_checks");
});

test("unreadable saved data is ignored", () => {
  for (const text of ["{not json", JSON.stringify({ schema: 2 }), "null", "[]"]) {
    const storage = new MemoryStorage();
    storage.setItem("grumble.project.v1", text);
    assert.equal(makeStore(storage).get(), null, text);
  }
});

test("each accepted change fires a change event", () => {
  const s = makeStore();
  let changes = 0;
  s.addEventListener("change", () => changes++);
  s.create(IDEA);
  s.beginTurn();
  s.create("x");
  assert.equal(changes, 2, "a refusal fires nothing");
});

test("turns need a Project", () => {
  assert.equal(makeStore().beginTurn(), 0);
  const s = makeStore();
  s.create(IDEA);
  assert.equal(s.beginTurn(), 1);
  assert.equal(s.beginTurn(), 2);
});
