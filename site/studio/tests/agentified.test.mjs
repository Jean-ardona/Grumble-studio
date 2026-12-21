// Checks that Grumble Studio's network, manifest and site actions work together.
// Adapted from the agentify-website skill's templates/tests/agentified.test.mjs.
// Run from Grumble-studio/: node --test site/studio/tests/
// These tests use the real runtime and the real page code, with a scripted model.
// They do not call an LLM provider.
//
// Left out from the template, because they do not apply: the irreversible action, its
// dialog and the chat-form bundles (no action here is irreversible), and the consent
// card (the Studio calls no partner site in this spec). Task 9 adds the network rules
// and one full Round on the scripted model.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { ActionRegistry } from "../runtime/actions.js";
import { AgentNetwork, validateNetwork } from "../runtime/kernel.js";
import { buildToolTable, dispatchToolCall, runAgent } from "../runtime/runner.js";
import { TraceBus } from "../runtime/trace.js";
import { StubDocument } from "./stub_document.mjs";
import { ScriptedModel } from "./scripted_model.mjs";
import { ToolArguments } from "../../../../agentic-web-main/conformance/tool_arguments.mjs";

const NETWORK_NAME = "grumble_studio";
const READ_ACTION = "get_project";
const ACTIONS = ["get_project", "set_checks", "get_app", "write_app", "edit_app", "run_tests"];
const BASE = "http://localhost:8080";
const CALL_BUDGET = 16000;

/** A localStorage stand-in, so the Project store saves as it does in the browser. */
class MemoryStorage {
  constructor() { this.map = new Map(); }
  getItem(k) { return this.map.has(k) ? this.map.get(k) : null; }
  setItem(k, v) { this.map.set(k, String(v)); }
  removeItem(k) { this.map.delete(k); }
}

// The store is created when its module loads, so give it a storage first. The page
// scripts get a DOM stand-in, as in the template.
globalThis.localStorage = new MemoryStorage();
globalThis.document = StubDocument.fromHtml(await readFile(new URL("../index.html", import.meta.url), "utf8"), `${BASE}/`);
// The DOM stand-in has a body but there is no window: run_tests must say it runs only in
// a browser.
const { registerActions, SiteActions } = await import("../site-actions.js");
const { store } = await import("../js/app-state.js");
const { StudioMount } = await import("../site.js");

const IDEA = "A to-do list for my hardware shop's orders";
const HOOKS = ["order-input", "order-item"];
const CHECKS = [
  { id: "add", title: "Adding works", steps: [{ do: "type", target: { testid: "order-input" }, text: "Hammer" }, { do: "press", target: { testid: "order-input" }, key: "Enter" }], expect: [{ is: "countChange", target: { testid: "order-item" }, by: 1 }] },
  { id: "empty", title: "Starts empty", steps: [], expect: [{ is: "count", target: { testid: "order-item" }, equals: 0 }] },
  { id: "keep", title: "Keeps orders", steps: [{ do: "reload" }], expect: [{ is: "exists", target: { testid: "order-input" } }] },
];
const APP = `<!doctype html>
<html lang="en">
<head><title>Orders</title></head>
<body>
<label for="o">New order</label><input id="o" data-testid="order-input">
<ul><li data-testid="order-item">Saw</li><li data-testid="order-item">Saw</li></ul>
</body>
</html>`;

class AgentifiedSiteTest {
  static async load() {
    const config = JSON.parse(await readFile(new URL(`../${NETWORK_NAME}.network.json`, import.meta.url), "utf8"));
    const manifest = JSON.parse(await readFile(new URL("../agent-manifest.json", import.meta.url), "utf8"));
    return { config, manifest, network: new AgentNetwork(config, NETWORK_NAME) };
  }

  static scope() {
    return { base: BASE, network: NETWORK_NAME };
  }

  static async registry() {
    const registry = new ActionRegistry();
    await registerActions({ register: registry.register.bind(registry, AgentifiedSiteTest.scope()) });
    return registry;
  }

  static context(loaded, registry, model) {
    return {
      network: loaded.network,
      manifest: loaded.manifest,
      actions: registry,
      baseOrigin: BASE,
      displayOrigin: new URL(BASE).host,
      trace: new TraceBus(),
      isTop: true,
      frontMan: loaded.network.findFrontMan(),
      history: [],
      llm: model,
      confirmWebsiteActions: AgentifiedSiteTest.approve,
    };
  }

  static ref(registry, name) {
    for (const entry of registry.catalog(AgentifiedSiteTest.scope())) {
      if (entry.name === name) return entry.ref;
    }
    throw new Error(`Action ${name} is not registered.`);
  }

  static async approve() {
    return true;
  }

  /** Run one action through the registry, as the runtime does. :return: Its result. */
  static async call(registry, name, args = {}) {
    const plan = registry.prepare({ kind: "action", action: AgentifiedSiteTest.ref(registry, name), arguments: args });
    const receipts = await registry.execute(plan, AgentifiedSiteTest.approve, `test-${name}`);
    return receipts[0].result;
  }

  /** A fresh Project, at the step named. */
  static at(step) {
    store.deleteProject();
    if (step === "no_project") return;
    store.create(IDEA);
    store.beginTurn();
    if (step === "write_checks") return;
    assert.equal(store.setChecks(HOOKS, CHECKS).ok, true);
    if (step === "confirm_checks") return;
    store.confirmChecks();
    if (step === "write_app") return;
    assert.equal(store.addVersion(APP, "First version").ok, true);
  }

  static snapshot() {
    return JSON.stringify(store.get());
  }
}

const A = AgentifiedSiteTest;

test("agentTools are the six local-only page actions, with no TODO left", async () => {
  const loaded = await A.load();
  const registry = await A.registry();
  const registered = new Map(registry.catalog(A.scope()).map((e) => [e.name, e]));
  assert.deepEqual([...registered.keys()], ACTIONS);
  assert.deepEqual(loaded.manifest.actions.agentTools, ACTIONS);
  for (const [name, entry] of registered) {
    assert.ok(!JSON.stringify([entry.description, entry.inputSchema]).includes("TODO"), `${name} has a TODO.`);
    assert.equal(entry.availability, "local-only", `${name} must be local-only.`);
    assert.notEqual(entry.effect, "irreversible", `${name} must not be irreversible.`);
    if (entry.effect === "write") {
      assert.ok(entry.description.includes("only when the visitor asks"), `The description of ${name} does not say to call it only when the visitor asks.`);
    }
  }
  assert.equal(registered.get("get_app").effect, "read");
});

test("the network is valid and offers each action as a website tool", async () => {
  const loaded = await A.load();
  assert.deepEqual(validateNetwork(loaded.network).errors, []);
  assert.equal(loaded.network.findFrontMan(), loaded.manifest.networks[0].front_man);
  assert.equal(loaded.manifest.peer_policy.mode, "closed");
  assert.deepEqual(loaded.manifest.allowed_peers, []);
  const registry = await A.registry();
  const ctx = A.context(loaded, registry, new ScriptedModel([]));
  const table = await buildToolTable(ctx, loaded.network.getAgentSpec(loaded.network.findFrontMan()), [], null);
  for (const name of ACTIONS) assert.ok(table.toolByName.has(`website_${name}`), `website_${name} is not offered.`);
});

test("the front agent reads the project through a website tool, within the call budget", async (t) => {
  A.at("confirm_checks");
  const loaded = await A.load();
  const registry = await A.registry();
  const model = new ScriptedModel([{ tool: `website_${READ_ACTION}`, arguments: {} }, { text: "Here is what I found." }]);
  const ctx = A.context(loaded, registry, model);
  const result = await runAgent(ctx, ctx.frontMan, "Where are we?", null, []);
  assert.ok(model.toolNames(0).includes(`website_${READ_ACTION}`));
  const receipt = model.toolResults(1)[0];
  assert.equal(receipt.status, "succeeded");
  assert.equal(receipt.result.next_step, "confirm_checks");
  assert.match(result.text, /found/);
  const sent = model.calls[0];
  const prompt = sent.messages[0].content.length;
  const tools = JSON.stringify(sent.tools).length;
  t.diagnostic(`Each model call sends ${prompt} characters of system prompt and ${tools} of tool definitions.`);
  assert.ok(prompt + tools <= CALL_BUDGET, `Each model call sends ${prompt + tools} characters, more than ${CALL_BUDGET}.`);
});

test("with no project, every action given the Stage 1 check's made-up values returns ok false", async () => {
  A.at("no_project");
  const registry = await A.registry();
  for (const entry of registry.catalog(A.scope())) {
    const args = ToolArguments.build(entry.inputSchema, []);
    const result = await A.call(registry, entry.name, args);
    assert.equal(result.ok, false, `${entry.name}(${JSON.stringify(args)}) returned ok`);
    assert.equal(typeof result.reason, "string");
    assert.ok("field" in result);
  }
  assert.equal(store.get(), null);
});

test("with a project, the made-up values are refused and change nothing", async () => {
  const registry = await A.registry();
  const made = new Map(registry.catalog(A.scope()).map((e) => [e.name, ToolArguments.build(e.inputSchema, [])]));
  // Arrays get items too, the way the check can build them from a schema.
  const full = {
    set_checks: { hooks: [ToolArguments.TEXT], checks: [{ id: ToolArguments.TEXT, title: ToolArguments.TEXT, steps: [], expect: [{ is: "exists", target: { text: ToolArguments.TEXT } }] }] },
    write_app: { html: ToolArguments.URI, summary: ToolArguments.TEXT },
    edit_app: { edits: [{ find: ToolArguments.TEXT, replace: ToolArguments.URI }], summary: ToolArguments.TEXT },
  };
  for (const step of ["write_checks", "confirm_checks", "write_app", "run_tests"]) {
    for (const name of ["set_checks", "write_app", "edit_app"]) {
      for (const args of [made.get(name), full[name]]) {
        A.at(step);
        const before = A.snapshot();
        const result = await A.call(registry, name, args);
        assert.equal(result.ok, false, `${step}: ${name}(${JSON.stringify(args)}) returned ok`);
        assert.equal(typeof result.reason, "string");
        assert.ok("field" in result, `${name} gave no field`);
        const after = JSON.parse(A.snapshot());
        after.log = JSON.parse(before).log; // a refusal adds a log entry, nothing else
        assert.equal(JSON.stringify(after), before, `${step}: ${name} changed the project`);
      }
    }
  }
});

test("a refusal is added to the Activity log", async () => {
  A.at("write_app");
  const registry = await A.registry();
  await A.call(registry, "write_app", { html: "<p>Hi</p>", summary: "Try" });
  const last = store.get().log.at(-1);
  assert.equal(last.who, "developer");
  assert.match(last.what, /^App refused: Not saved\. /);
});

test("get_project follows the steps, and confirm works only in confirm_checks", async () => {
  const registry = await A.registry();
  A.at("write_checks");
  let r = await A.call(registry, "get_project", {});
  assert.equal(r.next_step, "write_checks");
  r = await A.call(registry, "get_project", { confirm: true });
  assert.equal(r.ok, false);
  assert.equal(r.field, "confirm");
  A.at("confirm_checks");
  r = await A.call(registry, "get_project", {});
  assert.equal(r.next_step, "confirm_checks");
  assert.equal(r.checks.length, 3);
  assert.match(r.checks[0].line, /→/);
  r = await A.call(registry, "get_project", { confirm: true });
  assert.deepEqual([r.ok, r.confirmed, r.next_step], [true, true, "write_app"]);
  r = await A.call(registry, "get_project", { confirm: true });
  assert.equal(r.ok, false, "a second confirm is refused");
});

test("get_project never returns the App's HTML", async () => {
  A.at("run_tests");
  const registry = await A.registry();
  const r = await A.call(registry, "get_project", {});
  assert.deepEqual(r.version, { n: 1, bytes: store.currentVersion().bytes, summary: "First version" });
  assert.ok(!JSON.stringify(r).includes("<!doctype"));
  const app = await A.call(registry, "get_app", {});
  assert.deepEqual([app.ok, app.version, app.html], [true, 1, APP]);
});

test("set_checks stores valid checks as plain lines, and refuses bad ones with their path", async () => {
  A.at("write_checks");
  const registry = await A.registry();
  const bad = structuredClone(CHECKS);
  bad[2].steps = [{ do: "click", target: { testid: "nope" } }];
  let r = await A.call(registry, "set_checks", { hooks: HOOKS, checks: bad });
  assert.deepEqual([r.ok, r.field], [false, "checks[2].steps[0].target.testid"]);
  r = await A.call(registry, "set_checks", { hooks: HOOKS, checks: CHECKS });
  assert.equal(r.ok, true);
  assert.equal(r.checks.length, 3);
  assert.equal(r.next_step, "confirm_checks");
});

test("write_app stores a version and reports the round", async () => {
  A.at("write_app");
  const registry = await A.registry();
  const r = await A.call(registry, "write_app", { html: APP, summary: "First version" });
  assert.deepEqual([r.ok, r.version, r.round, r.next_step], [true, 1, 1, "run_tests"]);
  assert.equal(r.bytes, Buffer.byteLength(APP));
});

test("edit_app refuses a find that matches 0 or 2 times and changes nothing", async () => {
  A.at("run_tests");
  const registry = await A.registry();
  const before = A.snapshot();
  const cases = [
    [[{ find: "Hammer time", replace: "x" }], "edits[0].find", /matches nothing/],
    [[{ find: "<li data-testid=\"order-item\">Saw</li>", replace: "x" }], "edits[0].find", /matches 2 times/],
    [[{ find: "New order", replace: "Order" }, { find: "Saw", replace: "Nail" }], "edits[1].find", /matches 2 times/],
  ];
  for (const [edits, field, reason] of cases) {
    const r = await A.call(registry, "edit_app", { edits, summary: "Fix" });
    assert.deepEqual([r.ok, r.field], [false, field]);
    assert.match(r.reason, reason);
    assert.match(r.reason, /Nothing changed/);
    const now = JSON.parse(A.snapshot());
    now.log = JSON.parse(before).log;
    assert.equal(JSON.stringify(now), before);
  }
});

test("edit_app applies edits in order and stores a new version", async () => {
  A.at("run_tests");
  const registry = await A.registry();
  const r = await A.call(registry, "edit_app", {
    edits: [{ find: "<title>Orders</title>", replace: "<title>Shop orders</title>" }, { find: "Shop orders</title>", replace: "Shop orders, v2</title>" }],
    summary: "Better title",
  });
  assert.deepEqual([r.ok, r.version, r.round], [true, 2, 1]);
  assert.match(store.currentVersion().html, /<title>Shop orders, v2<\/title>/);
});

test("edit_app checks the edited App like write_app", async () => {
  A.at("run_tests");
  const registry = await A.registry();
  const r = await A.call(registry, "edit_app", { edits: [{ find: "</body>", replace: "<script>fetch('/x')</script></body>" }], summary: "Load data" });
  assert.deepEqual([r.ok, r.field], [false, "html"]);
  assert.equal(store.get().versions.length, 1);
});

test("run_tests needs confirmed checks and a version, and runs only in the browser", async () => {
  const registry = await A.registry();
  A.at("write_app");
  let r = await A.call(registry, "run_tests", {});
  assert.deepEqual([r.ok, r.field], [false, "version"]);
  A.at("run_tests");
  const before = A.snapshot();
  r = await A.call(registry, "run_tests", {});
  assert.equal(r.ok, false);
  assert.match(r.reason, /only in the visitor's browser/);
  assert.equal(A.snapshot(), before);
});

test("run_tests gives back a stored report without testing again", async () => {
  A.at("run_tests");
  const report = {
    version: 1, ranAt: "2027-03-15T10:00:00.000Z", passed: 1, total: 2,
    results: [{ id: "H1", kind: "health", title: "Loads", pass: true }, { id: "add", kind: "acceptance", title: "Adding works", pass: false, steps: "s", expected: "e", seen: "x" }],
  };
  store.setReport(report);
  const r = await (await A.call(await A.registry(), "run_tests", {}));
  assert.deepEqual([r.ok, r.already_tested, r.passed, r.total], [true, true, 1, 2]);
  assert.deepEqual(r.failures, [{ id: "add", title: "Adding works", steps: "s", expected: "e", seen: "x" }]);
  assert.equal(r.next_step, "wait_for_visitor");
});

test("odd arguments called directly never throw", async () => {
  for (const def of SiteActions.definitions()) {
    for (const args of [undefined, null, {}, { html: 5 }, { edits: "x" }, { hooks: null, checks: null }, { confirm: "yes" }]) {
      A.at("run_tests");
      const r = await def.execute(args);
      assert.equal(typeof r, "object", `${def.name}(${JSON.stringify(args)})`);
      if (r.ok === false) assert.equal(typeof r.reason, "string");
    }
  }
});

test("the schemas pass the runtime's checks, and the runtime refuses arguments they forbid", async () => {
  A.at("run_tests");
  const loaded = await A.load();
  const registry = await A.registry();
  const ctx = A.context(loaded, registry, new ScriptedModel([]));
  const table = await buildToolTable(ctx, loaded.network.getAgentSpec(loaded.network.findFrontMan()), [], null);
  const entry = table.toolByName.get("website_edit_app");
  await assert.rejects(dispatchToolCall(ctx, entry, { edits: [], summary: "x" }, null, []), /Invalid arguments/);
  assert.equal(store.get().versions.length, 1);
});

test("the store is shared by the page and the actions, and saved in localStorage", async () => {
  A.at("write_app");
  const registry = await A.registry();
  await A.call(registry, "write_app", { html: APP, summary: "First version" });
  const saved = JSON.parse(globalThis.localStorage.getItem("grumble.project.v1"));
  assert.equal(saved.versions.length, 1);
  assert.equal(StudioMount.store ?? store, store);
});

test("the chat asks for a key only when the site needs one from the visitor", () => {
  const engine = (fields) => ({ mockLLM: false, publisherFundedLLM: false, byokKey: "", ...fields });
  assert.equal(StudioMount.needsKey(engine({})), true);
  assert.equal(StudioMount.needsKey(engine({ byokKey: "demo" })), true);
  assert.equal(StudioMount.needsKey(engine({ byokKey: "AIza-visitor-0000" })), false);
  assert.equal(StudioMount.needsKey(engine({ publisherFundedLLM: true })), false);
  assert.equal(StudioMount.needsKey(engine({ mockLLM: true })), false);
});

test("each visitor message gets a turn number before it runs", async () => {
  A.at("write_app");
  const calls = [];
  const engine = { runTurn: async (text) => { calls.push([text, store.get().turn]); return { text: "ok" }; } };
  StudioMount.countTurns(engine);
  const before = store.get().turn;
  await engine.runTurn("build it");
  await engine.runTurn("again");
  assert.deepEqual(calls, [["build it", before + 1], ["again", before + 2]]);
});
