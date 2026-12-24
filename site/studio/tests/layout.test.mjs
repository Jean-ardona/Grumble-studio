// Unit test for js/layout.js. Run from Grumble-studio/: node --test site/studio/tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import { Layout } from "../js/layout.js";
import { SceneVocabulary as V } from "../js/scene-vocabulary.js";

const WORDS = "Order a custom cake in three easy steps today".split(" ");
const TRANSCRIPT = { words: WORDS.map((text, i) => ({ i, text, start: i * 0.5, end: i * 0.5 + 0.4 })) };

/** One scene with one short element of the given kind in the given slot. */
const planWith = (element, subtitles) => ({
  palette: "grape",
  subtitles,
  scenes: [{ id: "s1", from: 0, to: WORDS.length - 1, layout: "plain", elements: [element] }],
});

const SHORT = {
  text: { kind: "text", text: "Order a cake" },
  keyword: { kind: "keyword", text: "Cake" },
  list: { kind: "list", items: ["Pick a size", "Pay at pickup"] },
  number: { kind: "number", value: 40, label: "minutes" },
  icon: { kind: "icon", icon: "cake" },
  shape: { kind: "shape", shape: "circle" },
};

const within = (r, f) => r.x >= 0 && r.y >= 0 && r.x + r.w <= f.w && r.y + r.h <= f.h;

for (const format of ["vertical", "horizontal"]) {
  test(`every slot of the ${format} format keeps short elements inside the frame`, () => {
    const frame = Layout.frame(format);
    const safe = Layout.safeArea(frame);
    for (const slot of V.SLOTS) {
      for (const [kind, base] of Object.entries(SHORT)) {
        for (const size of V.SIZES) {
          const plan = planWith({ ...base, slot, size }, { style: "karaoke", position: "bottom", size: "l" });
          assert.equal(V.validate(plan, TRANSCRIPT).ok, true, `${kind} ${slot} ${size} is a valid plan`);
          const box = Layout.layout(plan, TRANSCRIPT, 0, frame).elements[0];
          const name = `${format} ${slot} ${kind} ${size}`;
          assert.ok(within(box.rect, frame), `${name} is inside the frame`);
          assert.ok(within(box.rect, { w: safe.x + safe.w, h: safe.y + safe.h }), `${name} is inside the safe area`);
          assert.equal(box.overflow, false, `${name} does not overflow`);
        }
      }
    }
  });

  test(`subtitles of the ${format} format stay inside the frame at every position and size`, () => {
    const frame = Layout.frame(format);
    for (const position of V.POSITIONS) {
      for (const size of V.SIZES) {
        for (const style of ["karaoke", "pop", "line"]) {
          const plan = planWith(SHORT.text && { ...SHORT.text, slot: "center" }, { style, position, size });
          const { subtitle } = Layout.layout(plan, TRANSCRIPT, 0, frame);
          assert.ok(within(subtitle.rect, frame), `${format} ${style} ${position} ${size}`);
          assert.equal(subtitle.overflow, false);
          const covered = subtitle.pages.flatMap((p) => p.lines.flatMap((l) => l.words.map((w) => w.i)));
          assert.deepEqual(covered, WORDS.map((_, i) => i), "every word is in a page");
        }
      }
    }
  });
}

test("a long text shrinks one step and then reports overflow instead of leaving the frame silently", () => {
  const frame = Layout.frame("vertical");
  const long = "x".repeat(60);
  const plan = planWith({ kind: "keyword", slot: "top", text: long, size: "xl" }, { style: "off", position: "bottom", size: "m" });
  const box = Layout.layout(plan, TRANSCRIPT, 0, frame).elements[0];
  assert.equal(box.size, "l", "one step down from xl");
  assert.equal(box.overflow, true);
});
