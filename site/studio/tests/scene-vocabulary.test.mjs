// Unit tests for js/scene-vocabulary.js and js/icons.js. Run from Grumble-studio/: node --test site/studio/tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import { SceneVocabulary as V } from "../js/scene-vocabulary.js";
import { ICONS, ICON_NAMES } from "../js/icons.js";

const TRANSCRIPT = { words: Array.from({ length: 31 }, (_, i) => ({ i, text: `w${i}`, start: i * 0.5, end: i * 0.5 + 0.4 })) };

/** The plan from design.md "A Scene plan". */
const plan = () => ({
  palette: "grape",
  subtitles: { style: "karaoke", position: "bottom", size: "l" },
  scenes: [
    { id: "s1", from: 0, to: 11, layout: "title", background: "gradient",
      elements: [
        { kind: "text", slot: "center", text: "Order a custom cake", size: "xl", enter: "pop", at: 2 },
        { kind: "icon", slot: "top", icon: "cake", enter: "fade", at: 0 },
      ] },
    { id: "s2", from: 12, to: 30, layout: "list",
      elements: [{ kind: "list", slot: "center", items: ["Pick a size", "Choose a flavour", "Pay at pickup"], reveal: [14, 20, 26] }] },
  ],
});

/** Change a copy of the plan, then check it. */
const check = (change, transcript = TRANSCRIPT) => {
  const p = plan();
  change(p);
  return V.validate(p, transcript);
};

function refused(change, field, reasonPattern) {
  const r = check(change);
  assert.equal(r.ok, false, `expected a refusal at ${field}`);
  assert.equal(r.field, field);
  if (reasonPattern) assert.match(r.reason, reasonPattern);
}

test("the design's plan is accepted, and the result is a copy", () => {
  const p = plan();
  const r = V.validate(p, TRANSCRIPT);
  assert.equal(r.ok, true);
  assert.deepEqual(r.plan, p);
  assert.notEqual(r.plan, p);
});

test("every kind, slot, enter, color, palette, background and style value is accepted", () => {
  const r = check((p) => {
    p.palette = "mono";
    p.subtitles = { style: "off", position: "top", size: "s" };
    p.scenes = [
      { id: "a", from: 0, to: 15, layout: "keyword", background: "blobs", elements: [
        { kind: "keyword", slot: "left", text: "Fresh", enter: "type", at: 1 },
        { kind: "number", slot: "right", value: 40.5, label: "minutes", enter: "slide", color: "accent", at: 3 },
        { kind: "shape", slot: "bottom", shape: "blob", color: "soft", enter: "none" },
        { kind: "text", slot: "top", text: "x", color: "ink", size: "s" },
      ] },
      { id: "b_2", from: 16, to: 30, layout: "number", background: "solid", elements: [] },
    ];
  });
  assert.equal(r.ok, true, r.reason);
  for (const style of ["karaoke", "pop", "line", "off"]) assert.equal(check((p) => { p.subtitles.style = style; }).ok, true);
  for (const palette of V.PALETTES) assert.equal(check((p) => { p.palette = palette; }).ok, true);
  for (const layout of V.LAYOUTS) assert.equal(check((p) => { p.scenes[0].layout = layout; }).ok, true);
  for (const shape of V.SHAPES) assert.equal(check((p) => { p.scenes[0].elements = [{ kind: "shape", slot: "center", shape }]; }).ok, true);
});

test("there are 40 icons, each with a path, and each is accepted", () => {
  assert.equal(ICON_NAMES.length, 40);
  for (const name of ICON_NAMES) {
    assert.match(ICONS[name], /^M[-0-9a-zA-Z .,]+$/, name);
    assert.equal(check((p) => { p.scenes[0].elements = [{ kind: "icon", slot: "top", icon: name }]; }).ok, true, name);
  }
});

test("refuses without a transcript, a non-object plan, or a plan over 32 KB", () => {
  assert.equal(V.validate(plan(), null).field, "plan");
  assert.equal(V.validate(plan(), { words: [] }).field, "plan");
  assert.equal(V.validate("plan", TRANSCRIPT).field, "plan");
  assert.equal(V.validate([], TRANSCRIPT).field, "plan");
  refused((p) => { p.scenes[0].elements = [{ kind: "text", slot: "center", text: "x".repeat(60) }]; p.pad = "x".repeat(33 * 1024); }, "plan", /32 KB/);
});

test("refuses a missing or extra top-level field", () => {
  refused((p) => { delete p.palette; }, "palette", /missing/);
  refused((p) => { delete p.subtitles; }, "subtitles", /missing/);
  refused((p) => { p.extra = 1; }, "extra", /not a field/);
});

test("refuses unknown palette and subtitle values, and a bad subtitles object", () => {
  refused((p) => { p.palette = "neon"; }, "palette", /one of/);
  refused((p) => { p.subtitles.style = "wobble"; }, "subtitles.style");
  refused((p) => { p.subtitles.position = "left"; }, "subtitles.position");
  refused((p) => { p.subtitles.size = "xxl"; }, "subtitles.size");
  refused((p) => { delete p.subtitles.size; }, "subtitles.size", /missing/);
  refused((p) => { p.subtitles.font = "x"; }, "subtitles.font", /not a field/);
  refused((p) => { p.subtitles = "karaoke"; }, "subtitles");
});

test("refuses 0 or 41 scenes, and 1 and 40 are accepted", () => {
  refused((p) => { p.scenes = []; }, "scenes", /1 to 40/);
  refused((p) => { p.scenes = "s1"; }, "scenes");
  const one = check((p) => { p.scenes = [{ id: "s1", from: 0, to: 30, layout: "plain", elements: [] }]; });
  assert.equal(one.ok, true);
  const long = { words: Array.from({ length: 60 }, (_, i) => ({ i })) };
  const many = (n) => (p) => {
    p.scenes = Array.from({ length: n }, (_, k) => ({ id: `s${k}`, from: k, to: k === n - 1 ? 59 : k, layout: "plain", elements: [] }));
  };
  assert.equal(check(many(40), long).ok, true);
  const r = check(many(41), long);
  assert.equal(r.field, "scenes");
  assert.match(r.reason, /1 to 40/);
});

test("refuses a bad scene: not an object, missing or extra field, bad or duplicate id", () => {
  refused((p) => { p.scenes[1] = 7; }, "scenes[1]");
  refused((p) => { delete p.scenes[0].layout; }, "scenes[0].layout", /missing/);
  refused((p) => { p.scenes[0].mood = "sad"; }, "scenes[0].mood", /not a field/);
  refused((p) => { p.scenes[0].id = "S 1"; }, "scenes[0].id");
  refused((p) => { p.scenes[0].id = 1; }, "scenes[0].id");
  refused((p) => { p.scenes[1].id = "s1"; }, "scenes[1].id", /twice/);
  refused((p) => { p.scenes[0].layout = "grid"; }, "scenes[0].layout");
  refused((p) => { p.scenes[0].background = "video"; }, "scenes[0].background");
});

test("refuses word spans that are not whole numbers, outside the transcript, or backwards", () => {
  refused((p) => { p.scenes[0].from = 0.5; }, "scenes[0].from", /whole/);
  refused((p) => { p.scenes[0].to = "11"; }, "scenes[0].to", /whole/);
  refused((p) => { p.scenes[1].to = 31; }, "scenes[1].to", /words 0 to 30/);
  refused((p) => { p.scenes[0].from = -1; }, "scenes[0].from", /words 0 to 30/);
  refused((p) => { p.scenes[0].to = -2; p.scenes[0].from = 0; }, "scenes[0].to");
  refused((p) => { p.scenes[0].to = 0; p.scenes[0].from = 5; p.scenes[1].from = 6; }, "scenes[0].to", /before from/);
});

test("refuses scenes that leave words out, overlap, or run out of order", () => {
  refused((p) => { p.scenes[0].from = 1; }, "scenes[0].from", /start at word 0/);
  refused((p) => { p.scenes[1].from = 14; }, "scenes[1].from", /Words 12 to 13 are in no scene/);
  refused((p) => { p.scenes[1].from = 11; }, "scenes[1].from", /overlaps/);
  refused((p) => { p.scenes.reverse(); }, "scenes[0].from");
  refused((p) => { p.scenes[1].to = 29; }, "scenes[1].to", /Every word/);
});

test("refuses more than 4 elements, a non-list, and an unknown or missing kind", () => {
  const e = { kind: "shape", slot: "center", shape: "circle" };
  refused((p) => { p.scenes[0].elements = [e, e, e, e, e]; }, "scenes[0].elements", /at most 4/);
  assert.equal(check((p) => { p.scenes[0].elements = [e, e, e, e]; }).ok, true);
  refused((p) => { p.scenes[0].elements = "none"; }, "scenes[0].elements");
  refused((p) => { p.scenes[0].elements = ["text"]; }, "scenes[0].elements[0]");
  refused((p) => { p.scenes[0].elements[0].kind = "video"; }, "scenes[0].elements[0].kind");
  refused((p) => { delete p.scenes[0].elements[0].kind; }, "scenes[0].elements[0].kind");
});

test("refuses a bad slot, enter, color, size, or an extra or missing field on an element", () => {
  refused((p) => { p.scenes[0].elements[0].slot = "corner"; }, "scenes[0].elements[0].slot");
  refused((p) => { delete p.scenes[0].elements[0].slot; }, "scenes[0].elements[0].slot", /missing/);
  refused((p) => { p.scenes[0].elements[0].enter = "spin"; }, "scenes[0].elements[0].enter");
  refused((p) => { p.scenes[0].elements[0].color = "red"; }, "scenes[0].elements[0].color");
  refused((p) => { p.scenes[0].elements[0].size = "huge"; }, "scenes[0].elements[0].size");
  refused((p) => { p.scenes[0].elements[0].items = ["a", "b"]; }, "scenes[0].elements[0].items", /not a field/);
  refused((p) => { delete p.scenes[0].elements[0].text; }, "scenes[0].elements[0].text", /missing/);
  refused((p) => { p.scenes[0].elements[0] = { kind: "keyword", slot: "center", text: "Hi", color: "ink" }; }, "scenes[0].elements[0].color", /not a field/);
});

test("refuses bad text: empty, not text, or over 60 characters", () => {
  refused((p) => { p.scenes[0].elements[0].text = "  "; }, "scenes[0].elements[0].text", /not empty/);
  refused((p) => { p.scenes[0].elements[0].text = 5; }, "scenes[0].elements[0].text");
  refused((p) => { p.scenes[0].elements[0].text = "x".repeat(61); }, "scenes[0].elements[0].text", /limit is 60/);
  assert.equal(check((p) => { p.scenes[0].elements[0].text = "x".repeat(60); }).ok, true);
});

test("refuses an unknown icon or shape, and a bad number", () => {
  refused((p) => { p.scenes[0].elements[1].icon = "dragon"; }, "scenes[0].elements[1].icon");
  refused((p) => { p.scenes[0].elements = [{ kind: "shape", slot: "center", shape: "star" }]; }, "scenes[0].elements[0].shape");
  const num = (extra) => (p) => { p.scenes[0].elements = [{ kind: "number", slot: "center", ...extra }]; };
  assert.equal(check(num({ value: 0 })).ok, true);
  refused(num({ value: "40" }), "scenes[0].elements[0].value");
  refused(num({ value: Infinity }), "scenes[0].elements[0].value");
  refused(num({ value: 2e9 }), "scenes[0].elements[0].value");
  refused(num({ value: 4, label: "x".repeat(41) }), "scenes[0].elements[0].label", /limit is 40/);
});

test("refuses a bad list: 1 or 6 items, a long item, a bad reveal", () => {
  const list = (extra) => (p) => { p.scenes[1].elements = [{ kind: "list", slot: "center", ...extra }]; };
  assert.equal(check(list({ items: ["a", "b"] })).ok, true);
  assert.equal(check(list({ items: ["a", "b", "c", "d", "e"] })).ok, true);
  refused(list({ items: ["a"] }), "scenes[1].elements[0].items", /2 to 5/);
  refused(list({ items: ["a", "b", "c", "d", "e", "f"] }), "scenes[1].elements[0].items", /2 to 5/);
  refused(list({ items: "a, b" }), "scenes[1].elements[0].items");
  refused(list({ items: ["a", "x".repeat(41)] }), "scenes[1].elements[0].items[1]", /limit is 40/);
  refused(list({ items: ["a", ""] }), "scenes[1].elements[0].items[1]");
  refused(list({ items: ["a", "b"], reveal: [14] }), "scenes[1].elements[0].reveal", /one word number per item/);
  refused(list({ items: ["a", "b"], reveal: [14, 31] }), "scenes[1].elements[0].reveal[1]", /outside this scene/);
  refused(list({ items: ["a", "b"], reveal: [14, 11] }), "scenes[1].elements[0].reveal[1]", /outside this scene/);
  refused(list({ items: ["a", "b"], reveal: [20, 14] }), "scenes[1].elements[0].reveal[1]", /backwards/);
});

test("refuses an `at` that is not a word of its scene", () => {
  refused((p) => { p.scenes[0].elements[0].at = 12; }, "scenes[0].elements[0].at", /outside this scene's words 0 to 11/);
  refused((p) => { p.scenes[0].elements[0].at = -1; }, "scenes[0].elements[0].at");
  refused((p) => { p.scenes[0].elements[0].at = 1.5; }, "scenes[0].elements[0].at", /whole/);
});

test("the first problem wins, in document order", () => {
  const r = check((p) => { p.palette = "neon"; p.scenes[0].id = "BAD"; });
  assert.equal(r.field, "palette");
  const s = check((p) => { p.scenes[0].elements[0].text = ""; p.scenes[1].layout = "grid"; });
  assert.equal(s.field, "scenes[0].elements[0].text");
});

test("line writes a scene as one plain line", () => {
  const p = plan();
  assert.equal(V.line(p.scenes[1]), 's2 · words 12–30 · list "Pick a size", "Choose a flavour", "Pay at pickup"');
  assert.equal(V.line(p.scenes[0]), 's1 · words 0–11 · text "Order a custom cake" + icon cake');
  assert.equal(V.line({ id: "s3", from: 1, to: 2, layout: "plain", elements: [] }), "s3 · words 1–2 · subtitles only");
  const rest = [
    { kind: "keyword", slot: "center", text: "Fresh" },
    { kind: "number", slot: "center", value: 40, label: "minutes" },
    { kind: "number", slot: "center", value: 7 },
    { kind: "shape", slot: "center", shape: "ring" },
  ];
  assert.equal(V.line({ id: "k", from: 0, to: 1, layout: "keyword", elements: rest }),
    'k · words 0–1 · keyword "Fresh" + number 40 "minutes" + number 7 + shape ring');
});
