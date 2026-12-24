// Unit tests for js/measure.js. Run from Grumble-studio/: node --test site/studio/tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import { Measure, contrastRatio } from "../js/measure.js";
import { SceneVocabulary as V } from "../js/scene-vocabulary.js";

// 30 words, one every half second: 0 to 14.9 s.
const TRANSCRIPT = { words: Array.from({ length: 30 }, (_, i) => ({ i, text: `word${i}`, start: i / 2, end: i / 2 + 0.4 })) };

/** A plan every Measurement passes in the vertical format. */
const good = () => ({
  palette: "grape",
  subtitles: { style: "karaoke", position: "bottom", size: "l" },
  scenes: [
    { id: "s1", from: 0, to: 9, layout: "title", elements: [
      { kind: "icon", slot: "top", icon: "cake", enter: "fade", at: 0 },
      { kind: "text", slot: "center", text: "Order a cake", size: "m", enter: "pop", at: 0 },
    ] },
    { id: "s2", from: 10, to: 19, layout: "list", elements: [
      { kind: "list", slot: "center", items: ["Pick a size", "Choose a flavour", "Pay at pickup"], size: "m", reveal: [10, 13, 16] },
    ] },
    { id: "s3", from: 20, to: 29, layout: "number", elements: [
      { kind: "number", slot: "center", value: 40, label: "minutes", size: "xl", enter: "slide", at: 20 },
    ] },
  ],
});

/** Measure a changed copy of the good plan. :return: The Measurement of one kind. */
const run = (kind, change, format = "vertical") => {
  const plan = good();
  change(plan);
  const checked = V.validate(plan, TRANSCRIPT);
  assert.equal(checked.ok, true, `the changed plan is valid: ${checked.reason}`);
  return Measure.measure(plan, TRANSCRIPT, format).find((m) => m.kind === kind);
};

test("one plan passes every Measurement, in both formats", () => {
  for (const format of ["vertical", "horizontal"]) {
    const all = Measure.measure(good(), TRANSCRIPT, format);
    assert.deepEqual(all.map((m) => m.kind), Measure.KINDS);
    assert.deepEqual(all.filter((m) => !m.pass).map((m) => `${m.kind}: ${m.seen}`), [], format);
    const review = Measure.review(all);
    assert.deepEqual([review.approved, review.failed, review.total], [true, 0, 9]);
  }
});

test("subtitle_sync fails when the line style shows words early, at the time the line appears", () => {
  const m = run("subtitle_sync", (p) => { p.subtitles.style = "line"; });
  assert.equal(m.pass, false);
  assert.equal(m.time, 0);
  assert.match(m.seen, /before it is said/);
});

test("reading_time fails for a long text on screen for 0.4 s, at the second it enters", () => {
  const m = run("reading_time", (p) => {
    p.scenes[2].elements.push({ kind: "text", slot: "top", text: "Pick the flavour you like best", size: "m", at: 29 });
  });
  assert.equal(m.pass, false);
  assert.equal(m.time, 14.5);
  assert.match(m.seen, /0\.4 s; it needs 2\.4 s/);
});

test("text_size fails for small subtitles, from the first second", () => {
  const m = run("text_size", (p) => { p.subtitles.size = "m"; });
  assert.equal(m.pass, false);
  assert.equal(m.time, 0);
});

test("contrast fails for soft text on the ocean gradient, at the second it enters", () => {
  const m = run("contrast", (p) => {
    p.palette = "ocean";
    p.scenes[1].elements.push({ kind: "text", slot: "top", text: "Tiny note", size: "m", color: "soft", at: 12 });
  });
  assert.equal(m.pass, false);
  assert.equal(m.time, 6);
  assert.match(m.seen, /soft on the ocean background is 3\.0:1; it needs 4\.5:1/);
});

test("safe_zone fails in the vertical format for text under the app buttons, and not in the horizontal one", () => {
  const change = (p) => {
    p.scenes[0].elements = [{ kind: "text", slot: "right", text: "Pick a size now", size: "m", at: 0 }];
  };
  const m = run("safe_zone", change);
  assert.equal(m.pass, false);
  assert.equal(m.time, 0);
  assert.match(m.seen, /under the app buttons/);
  assert.equal(run("safe_zone", change, "horizontal").pass, true);
});

test("overflow fails for a text too long for its slot, at the second it enters", () => {
  const m = run("overflow", (p) => {
    p.scenes[1].elements.push({ kind: "keyword", slot: "top", text: "x".repeat(60), size: "xl", at: 10 });
  });
  assert.equal(m.pass, false);
  assert.equal(m.time, 5);
});

test("overlap fails for two texts on top of each other, at the first frame they share", () => {
  const m = run("overlap", (p) => {
    p.scenes[1].elements = [
      { kind: "text", slot: "center", text: "Pick a size", size: "m", at: 10 },
      { kind: "text", slot: "left", text: "Choose now", size: "m", at: 10 },
    ];
  });
  assert.equal(m.pass, false);
  assert.equal(m.time, 5);
});

test("static fails when subtitles are off and nothing changes for over 4 s, from where the stretch starts", () => {
  const m = run("static", (p) => { p.subtitles.style = "off"; });
  assert.equal(m.pass, false);
  assert.equal(m.time, 0);
  assert.match(m.seen, /nothing changes for 5\.0 s/);
});

test("silent_text fails when words are spoken with no text on screen, from where the stretch starts", () => {
  const m = run("silent_text", (p) => {
    p.subtitles.style = "off";
    p.scenes[0].elements = [];
  });
  assert.equal(m.pass, false);
  assert.equal(m.time, 0);
  assert.match(m.seen, /for 5\.0 s with no text/);
});

test("a failed Measurement stops approval, and each kind keeps at most 5 failures with a count", () => {
  const plan = good();
  plan.subtitles.size = "m";
  const review = Measure.review(Measure.measure(plan, TRANSCRIPT, "vertical"));
  assert.equal(review.approved, false);
  assert.ok(review.failed >= 1);
  for (const m of review.measurements) assert.ok(m.failures.length <= 5 && m.failures.length <= m.count);
});

test("contrastRatio follows WCAG", () => {
  assert.equal(Math.round(contrastRatio("#000000", "#FFFFFF")), 21);
  assert.equal(contrastRatio("#777777", "#777777"), 1);
});
