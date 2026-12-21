// Unit tests for js/check-vocabulary.js. Run from Grumble-studio/: node --test site/studio/tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import { CheckVocabulary } from "../js/check-vocabulary.js";

const HOOKS = ["order-input", "add-order", "order-list", "order-item", "empty-hint", "done-box", "size-pick"];

const addOrder = () => ({
  id: "add-order",
  title: "Adding an order puts it on the list",
  steps: [
    { do: "type", target: { label: "New order" }, text: "Hammer" },
    { do: "click", target: { role: "button", name: "Add" } },
  ],
  expect: [
    { is: "countChange", target: { testid: "order-item" }, by: 1 },
    { is: "textContains", target: { testid: "order-list" }, text: "Hammer" },
  ],
});

const emptyHint = () => ({
  id: "empty-hint",
  title: "An empty list says so",
  steps: [],
  expect: [{ is: "visible", target: { testid: "empty-hint" } }],
});

const keepsOrders = () => ({
  id: "keeps-orders",
  title: "Orders survive a reload",
  steps: [
    { do: "type", target: { testid: "order-input" }, text: "Nails" },
    { do: "press", target: { testid: "order-input" }, key: "Enter" },
    { do: "reload" },
  ],
  expect: [{ is: "count", target: { testid: "order-item" }, equals: 1 }],
});

const base = () => [addOrder(), emptyHint(), keepsOrders()];

/** Validate base() after changing it, and return the result. */
function withChange(change, hooks = HOOKS) {
  const checks = base();
  change(checks);
  return CheckVocabulary.validate(hooks, checks);
}

function assertRefused(result, field, reasonPart) {
  assert.equal(result.ok, false, `expected a refusal at ${field}, got ok`);
  assert.equal(result.field, field);
  assert.equal(typeof result.reason, "string");
  if (reasonPart) assert.match(result.reason, reasonPart);
}

test("a clean set of checks is accepted, with plain lines", () => {
  const r = CheckVocabulary.validate(HOOKS, base());
  assert.equal(r.ok, true);
  assert.deepEqual(r.hooks, HOOKS);
  assert.equal(r.checks.length, 3);
  assert.equal(r.lines.length, 3);
});

test("every step type is accepted", () => {
  const steps = [
    { do: "type", target: { label: "New order" }, text: "Hammer" },
    { do: "click", target: { role: "button", name: "Add" } },
    { do: "press", target: { testid: "order-input" }, key: "Escape" },
    { do: "select", target: { testid: "size-pick" }, value: "Large" },
    { do: "setChecked", target: { role: "checkbox", name: "Done" }, checked: true },
    { do: "wait", ms: 1000 },
    { do: "reload" },
  ];
  const r = withChange((c) => { c[0].steps = steps; });
  assert.equal(r.ok, true, r.reason);
  assert.deepEqual(r.checks[0].steps.map((s) => s.do), Object.keys(CheckVocabulary.STEPS));
});

test("every press key is accepted", () => {
  for (const key of CheckVocabulary.KEYS) {
    const r = withChange((c) => { c[0].steps = [{ do: "press", target: { testid: "order-input" }, key }]; });
    assert.equal(r.ok, true, `${key}: ${r.reason}`);
  }
});

test("every expectation type is accepted", () => {
  const expect = [
    { is: "exists", target: { testid: "order-list" } },
    { is: "absent", target: { text: "Error" } },
    { is: "visible", target: { testid: "empty-hint" } },
    { is: "textContains", target: { testid: "order-list" }, text: "Hammer" },
    { is: "textEquals", target: { testid: "order-item" }, text: "Hammer" },
    { is: "valueEquals", target: { label: "New order" }, value: "" },
  ];
  const more = [
    { is: "count", target: { testid: "order-item" }, equals: 2 },
    { is: "count", target: { testid: "order-item" }, atLeast: 1 },
    { is: "countChange", target: { testid: "order-item" }, by: -1 },
    { is: "checked", target: { testid: "done-box" }, checked: false },
  ];
  const r = withChange((c) => { c[0].expect = expect; c[1].expect = more; });
  assert.equal(r.ok, true, r.reason);
  const types = new Set([...r.checks[0].expect, ...r.checks[1].expect].map((e) => e.is));
  assert.deepEqual([...types].sort(), Object.keys(CheckVocabulary.EXPECTS).sort());
});

test("every target kind and role is accepted", () => {
  for (const role of CheckVocabulary.ROLES) {
    const r = withChange((c) => { c[0].steps = [{ do: "click", target: { role, name: "Go" } }]; });
    assert.equal(r.ok, true, `${role}: ${r.reason}`);
  }
  const r = withChange((c) => {
    c[0].expect = [
      { is: "exists", target: { testid: "order-list" } },
      { is: "exists", target: { label: "New order" } },
      { is: "exists", target: { text: "Picked up" } },
      { is: "exists", target: { role: "link", name: "Help" } },
    ];
  });
  assert.equal(r.ok, true, r.reason);
});

test("3 and 8 checks are accepted; 2 and 9 are refused", () => {
  const many = (n) => Array.from({ length: n }, (_, i) => ({ ...emptyHint(), id: `check-${i}` }));
  assert.equal(CheckVocabulary.validate(HOOKS, many(3)).ok, true);
  assert.equal(CheckVocabulary.validate(HOOKS, many(8)).ok, true);
  assertRefused(CheckVocabulary.validate(HOOKS, many(2)), "checks", /at least 3/);
  assertRefused(CheckVocabulary.validate(HOOKS, many(9)), "checks", /at most 8/);
});

test("limits at their edge are accepted", () => {
  const r = withChange((c) => {
    c[0].title = "t".repeat(140);
    c[0].steps = Array.from({ length: 12 }, () => ({ do: "type", target: { label: "x".repeat(100) }, text: "y".repeat(200) }));
    c[0].expect = Array.from({ length: 6 }, () => ({ is: "textContains", target: { testid: "order-list" }, text: "z".repeat(200) }));
    c[1].steps = [{ do: "wait", ms: 0 }];
    c[1].expect = [{ is: "countChange", target: { testid: "order-item" }, by: 0 }];
  });
  assert.equal(r.ok, true, r.reason);
});

// One case per refusal in design "Check vocabulary", with the path it must name.
const refusals = [
  ["hooks not a list", (c) => c, "hooks", /list of names/, "not a list"],
  ["too many hooks", (c) => c, "hooks", /at most 30/, Array.from({ length: 31 }, (_, i) => `h-${i}`)],
  ["bad hook name", (c) => c, "hooks[1]", /lower case/, ["order-item", "Order Item"]],
  ["duplicate hook", (c) => c, "hooks[1]", /twice/, ["order-item", "order-item"]],
  ["checks not a list", () => "nope", "checks", /list of Acceptance checks/],
  ["check not an object", (c) => { c[1] = "check"; }, "checks[1]", /object/],
  ["extra field on a check", (c) => { c[0].passed = true; }, "checks[0].passed", /not a field of a check/],
  ["bad id", (c) => { c[0].id = "Add Order"; }, "checks[0].id", /lower case/],
  ["duplicate id", (c) => { c[2].id = "add-order"; }, "checks[2].id", /another check/],
  ["missing title", (c) => { delete c[0].title; }, "checks[0].title", /must be text/],
  ["empty title", (c) => { c[0].title = "  "; }, "checks[0].title", /empty/],
  ["title over its limit", (c) => { c[0].title = "t".repeat(141); }, "checks[0].title", /limit is 140/],
  ["steps not a list", (c) => { c[0].steps = {}; }, "checks[0].steps", /must be a list/],
  ["too many steps", (c) => { c[0].steps = Array.from({ length: 13 }, () => ({ do: "reload" })); }, "checks[0].steps", /at most 12/],
  ["expect not a list", (c) => { delete c[0].expect; }, "checks[0].expect", /must be a list/],
  ["no expectation", (c) => { c[0].expect = []; }, "checks[0].expect", /1 to 6/],
  ["too many expectations", (c) => { c[0].expect = Array(7).fill({ is: "exists", target: { text: "a" } }); }, "checks[0].expect", /1 to 6/],
  ["step not an object", (c) => { c[0].steps[1] = null; }, "checks[0].steps[1]", /object/],
  ["unknown step", (c) => { c[0].steps[0] = { do: "hover", target: { text: "a" } }; }, "checks[0].steps[0].do", /Unknown step "hover"/],
  ["missing step field", (c) => { delete c[0].steps[0].text; }, "checks[0].steps[0].text", /needs text/],
  ["extra step field", (c) => { c[0].steps[1].text = "x"; }, "checks[0].steps[1].text", /not a field of a "click" step/],
  ["type text over its limit", (c) => { c[0].steps[0].text = "y".repeat(201); }, "checks[0].steps[0].text", /limit is 200/],
  ["type text not a string", (c) => { c[0].steps[0].text = 5; }, "checks[0].steps[0].text", /must be text/],
  ["unknown key", (c) => { c[2].steps[1].key = "ArrowUp"; }, "checks[2].steps[1].key", /Enter, Escape, Tab, Space/],
  ["select value not text", (c) => { c[0].steps = [{ do: "select", target: { testid: "size-pick" }, value: 3 }]; }, "checks[0].steps[0].value", /must be text/],
  ["setChecked not a boolean", (c) => { c[0].steps = [{ do: "setChecked", target: { testid: "done-box" }, checked: "yes" }]; }, "checks[0].steps[0].checked", /true or false/],
  ["wait over its limit", (c) => { c[0].steps = [{ do: "wait", ms: 1001 }]; }, "checks[0].steps[0].ms", /0 to 1000/],
  ["target not an object", (c) => { c[0].steps[1].target = "Add"; }, "checks[0].steps[1].target", /target is an object/],
  ["target with no kind", (c) => { c[0].steps[1].target = {}; }, "checks[0].steps[1].target", /uses none/],
  ["target with two kinds", (c) => { c[0].steps[1].target = { testid: "add-order", label: "Add" }; }, "checks[0].steps[1].target", /testid and label/],
  ["extra field on a target", (c) => { c[0].steps[0].target.css = "#x"; }, "checks[0].steps[0].target.css", /not a field of a "label" target/],
  ["testid not in hooks", (c) => { c[0].expect[0].target = { testid: "orders" }; }, "checks[0].expect[0].target.testid", /not in hooks/],
  ["unknown role", (c) => { c[0].steps[1].target.role = "slider"; }, "checks[0].steps[1].target.role", /button, link, checkbox, textbox/],
  ["role without name", (c) => { delete c[0].steps[1].target.name; }, "checks[0].steps[1].target.name", /needs name/],
  ["name without role", (c) => { c[0].steps[1].target = { name: "Add" }; }, "checks[0].steps[1].target", /uses none/],
  ["target text over its limit", (c) => { c[0].steps[0].target.label = "x".repeat(101); }, "checks[0].steps[0].target.label", /limit is 100/],
  ["expectation not an object", (c) => { c[0].expect[0] = [1]; }, "checks[0].expect[0]", /object/],
  ["unknown expectation", (c) => { c[0].expect[0] = { is: "passes", target: { text: "a" } }; }, "checks[0].expect[0].is", /Unknown expectation "passes"/],
  ["missing expectation field", (c) => { delete c[0].expect[1].text; }, "checks[0].expect[1].text", /needs text/],
  ["extra expectation field", (c) => { c[1].expect[0].text = "x"; }, "checks[1].expect[0].text", /not a field of a "visible" expectation/],
  ["expectation text over its limit", (c) => { c[0].expect[1].text = "z".repeat(201); }, "checks[0].expect[1].text", /limit is 200/],
  ["valueEquals without value", (c) => { c[0].expect[0] = { is: "valueEquals", target: { label: "New order" } }; }, "checks[0].expect[0].value", /needs value/],
  ["checked not a boolean", (c) => { c[0].expect[0] = { is: "checked", target: { testid: "done-box" }, checked: 1 }; }, "checks[0].expect[0].checked", /true or false/],
  ["count with neither bound", (c) => { delete c[2].expect[0].equals; }, "checks[2].expect[0]", /exactly one of equals or atLeast/],
  ["count with both bounds", (c) => { c[2].expect[0].atLeast = 1; }, "checks[2].expect[0]", /exactly one of equals or atLeast/],
  ["count not a whole number", (c) => { c[2].expect[0].equals = 1.5; }, "checks[2].expect[0].equals", /whole number/],
  ["countChange not a whole number", (c) => { c[0].expect[0].by = "1"; }, "checks[0].expect[0].by", /whole number/],
  ["null counts as a value", (c) => { c[1].steps = [{ do: "reload", target: null }]; }, "checks[1].steps[0].target", /not a field of a "reload" step/],
];

for (const [name, change, field, reason, hooks] of refusals) {
  test(`refused: ${name}`, () => {
    const checks = base();
    const replaced = change(checks);
    const result = CheckVocabulary.validate(hooks ?? HOOKS, replaced ?? checks);
    assertRefused(result, field, reason);
  });
}

test("odd input never throws", () => {
  const odd = [undefined, null, 0, "", [], {}, [null, null, null], [[], [], []], [{ steps: [], expect: [] }, 1, 2]];
  for (const hooks of [undefined, null, [], {}, [1]]) {
    for (const checks of odd) {
      const r = CheckVocabulary.validate(hooks, checks);
      assert.equal(r.ok, false);
      assert.equal(typeof r.reason, "string");
      assert.equal(typeof r.field, "string");
    }
  }
});

test("accepted checks keep only known fields, with outer spaces trimmed", () => {
  const r = withChange((c) => {
    c[0].title = "  Adding an order puts it on the list ";
    c[0].steps[1].target.name = " Add ";
    c[0].steps[0].ignored = undefined;
  });
  assert.equal(r.ok, true, r.reason);
  assert.equal(r.checks[0].title, "Adding an order puts it on the list");
  assert.deepEqual(r.checks[0].steps[1].target, { role: "button", name: "Add" });
  assert.deepEqual(Object.keys(r.checks[0].steps[0]), ["do", "target", "text"]);
});

test("plain lines", () => {
  const r = withChange((c) => {
    c.push({
      id: "tick-done",
      title: "Ticking an order marks it done",
      steps: [
        { do: "setChecked", target: { role: "checkbox", name: "Done" }, checked: true },
        { do: "select", target: { label: "Size" }, value: "Large" },
        { do: "wait", ms: 200 },
      ],
      expect: [
        { is: "checked", target: { testid: "done-box" }, checked: true },
        { is: "absent", target: { text: "Picked up" } },
        { is: "count", target: { testid: "order-item" }, atLeast: 1 },
        { is: "countChange", target: { testid: "order-item" }, by: -1 },
      ],
    });
  });
  assert.equal(r.ok, true, r.reason);
  assert.deepEqual(r.lines, [
    "type \"Hammer\" in [New order] · click [Add] → [order-item] count +1 · [order-list] contains \"Hammer\"",
    "on load → [empty-hint] is visible",
    "type \"Nails\" in [order-input] · press Enter in [order-input] · reload → [order-item] count 1",
    "tick [Done] · choose \"Large\" in [Size] · wait 200 ms → [done-box] ticked · no [\"Picked up\"] · [order-item] count at least 1 · [order-item] count −1",
  ]);
});
