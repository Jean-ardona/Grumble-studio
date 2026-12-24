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

const NEW = { brief: "A 40-second explainer for my bakery customers", format: "vertical", audio: { name: "voice.m4a", bytes: 812345, seconds: 41.2 } };
const TRANSCRIPT = {
  language: "en",
  words: ["Hello,", "this", "is", "my", "bakery."].map((text, i) => ({ i, text, start: i * 0.5, end: i * 0.5 + 0.4 })),
};
const PLAN = { palette: "grape", scenes: [{ id: "s1", from: 0, to: 4 }] };
const review = (failed, total = 5) => ({
  approved: failed === 0, failed, total,
  measurements: Array.from({ length: total }, (_, i) => ({ id: `m${i}`, kind: "static", pass: i >= failed })),
});

function makeStore(storage = new MemoryStorage()) {
  let t = Date.parse("2027-03-15T10:00:00Z");
  return new ProjectStore({ storage, now: () => new Date((t += 1000)), random: () => 0.5 });
}

/** A store in the step named, through the real transitions. */
function storeAt(step) {
  const s = makeStore();
  if (step === "no_project") return s;
  assert.equal(s.create(NEW).ok, true);
  s.beginTurn();
  if (step === "transcribe") return s;
  assert.equal(s.setTranscript(TRANSCRIPT).ok, true);
  if (step === "write_scenes") return s;
  assert.equal(s.addVersion(PLAN, "First cut").ok, true);
  if (step === "review") return s;
  if (step === "approved") { assert.equal(s.setReview(review(0)).ok, true); return s; }
  assert.equal(s.setReview(review(2)).ok, true);
  if (step === "wait_for_visitor") return s;
  s.beginTurn();
  if (step === "fix_scenes") return s;
  assert.equal(s.addVersion(PLAN, "Second").ok, true);
  s.setReview(review(2));
  s.beginTurn();
  assert.equal(s.addVersion(PLAN, "Third").ok, true);
  s.setReview(review(2));
  s.beginTurn();
  assert.equal(step, "job_limit");
  return s;
}

test("next_step: every row of the table", () => {
  for (const step of ["no_project", "transcribe", "write_scenes", "review", "approved", "wait_for_visitor", "fix_scenes", "job_limit"]) {
    assert.equal(storeAt(step).nextStep(), step, step);
  }
});

test("next_step: approved wins over the Job limit, and the limit over waiting", () => {
  const s = storeAt("job_limit");
  assert.equal(s.nextStep(), "job_limit");
  s.beginTurn();
  s.makeCurrent(1);
  assert.equal(s.nextStep(), "job_limit");
  const a = storeAt("approved");
  assert.equal(a.nextStep(), "approved");
});

test("create: refuses a bad brief, format or audio and keeps nothing", () => {
  const s = makeStore();
  assert.equal(s.create({ ...NEW, brief: "short" }).field, "brief");
  assert.equal(s.create({ ...NEW, brief: "x".repeat(501) }).field, "brief");
  assert.equal(s.create({ ...NEW, format: "square" }).field, "format");
  assert.equal(s.create({ ...NEW, audio: { name: "a.mp3", bytes: 0, seconds: 10 } }).field, "audio");
  assert.equal(s.create({ ...NEW, audio: null }).field, "audio");
  assert.equal(s.get(), null);
});

test("create: stores brief, format and audio meta, not the audio", () => {
  const s = makeStore();
  const r = s.create(NEW);
  assert.equal(r.ok, true);
  const p = s.get();
  assert.deepEqual(p.audio, { name: "voice.m4a", bytes: 812345, seconds: 41.2 });
  assert.equal(p.format, "vertical");
  assert.equal(p.schema, 2);
  assert.equal(p.id, r.id);
});

test("setTranscript: accepts words, refuses bad ones with a path", () => {
  const s = storeAt("transcribe");
  const bad = (words) => s.setTranscript({ language: "en", words });
  assert.equal(bad([]).reason, "No speech found.");
  assert.equal(bad([{ i: 1, text: "a", start: 0, end: 1 }]).field, "transcript.words[0]");
  assert.equal(bad([{ i: 0, text: " ", start: 0, end: 1 }]).field, "transcript.words[0].text");
  assert.equal(bad([{ i: 0, text: "a", start: 0, end: 1 }, { i: 1, text: "b", start: 0.5, end: 2 }, { i: 2, text: "c", start: 0.2, end: 3 }]).field, "transcript.words[2].start");
  assert.equal(s.setTranscript({ language: "english", words: TRANSCRIPT.words }).field, "transcript");
  assert.equal(s.nextStep(), "transcribe");
  assert.deepEqual(s.setTranscript({ language: "fr", words: [{ i: 0, text: "Salut", start: 0.123, end: 0.456 }] }), { ok: true, words: 1 });
  assert.deepEqual(s.get().transcript.words[0], { i: 0, text: "Salut", start: 0.12, end: 0.46 });
});

test("editWord: changes the text, never the times", () => {
  const s = storeAt("write_scenes");
  assert.equal(s.editWord(4, "bakery!").ok, true);
  const w = s.get().transcript.words[4];
  assert.equal(w.text, "bakery!");
  assert.equal(w.start, 2);
  assert.equal(s.editWord(9, "x").ok, false);
  assert.equal(s.editWord(0, "").ok, false);
});

test("addVersion: only in write_scenes and fix_scenes, one Round per turn", () => {
  for (const step of ["no_project", "transcribe", "review", "approved", "wait_for_visitor", "job_limit"]) {
    const r = storeAt(step).addVersion(PLAN, "x");
    assert.equal(r.ok, false, step);
    assert.equal(r.field, step === "no_project" ? "project" : "step", step);
  }
  const s = storeAt("write_scenes");
  assert.deepEqual(s.addVersion(PLAN, "First cut"), { ok: true, version: 1, round: 1 });
  assert.equal(s.get().roundOpen, true);
  assert.equal(s.addVersion(PLAN, "again").ok, false, "a second version before the review");
  assert.equal(s.setReview(review(1)).roundEnded, true);
  assert.equal(s.get().lastRoundTurn, s.get().turn);
  assert.equal(s.addVersion(PLAN, "same turn").ok, false, "no second Round in the same turn");
  s.beginTurn();
  assert.equal(s.addVersion(PLAN, "next turn").ok, true);
  assert.equal(s.get().roundsUsed, 2);
});

test("addVersion: refuses a bad summary or plan and changes nothing", () => {
  const s = storeAt("write_scenes");
  assert.equal(s.addVersion(PLAN, "").field, "summary");
  assert.equal(s.addVersion(PLAN, "x".repeat(141)).field, "summary");
  assert.equal(s.addVersion(null, "ok").field, "plan");
  assert.equal(s.addVersion([], "ok").field, "plan");
  assert.equal(s.addVersion({ pad: "x".repeat(33 * 1024) }, "ok").field, "plan");
  assert.equal(s.get().versions.length, 0);
  assert.equal(s.get().roundsUsed, 0);
});

test("the Job limit: three Rounds, then job_limit", () => {
  const s = storeAt("job_limit");
  assert.equal(s.get().roundsUsed, 3);
  assert.equal(s.roundLabel(), "Round 3 of 3");
  assert.equal(s.addVersion(PLAN, "fourth").field, "step");
});

test("setReview: code decides approval and checks the counts", () => {
  const s = storeAt("review");
  assert.equal(s.setReview({ ...review(2), approved: true }).ok, false);
  assert.equal(s.setReview({ ...review(0), approved: false }).ok, false);
  assert.equal(s.setReview({ ...review(1), total: 9 }).ok, false);
  assert.equal(s.setReview({ ...review(1), failed: -1 }).ok, false);
  assert.equal(s.nextStep(), "review");
  assert.equal(s.setReview(review(0)).ok, true);
  assert.equal(s.nextStep(), "approved");
});

test("makeCurrent: an earlier version becomes current, and its review decides the step", () => {
  const s = storeAt("fix_scenes");
  s.addVersion(PLAN, "Second");
  s.setReview(review(0));
  assert.equal(s.nextStep(), "approved");
  assert.equal(s.makeCurrent(1).ok, true);
  assert.equal(s.get().current, 1);
  assert.equal(s.get().roundOpen, false);
  assert.equal(s.get().job.open, false, "the approval closed the Job");
  assert.equal(s.nextStep(), "job_limit", "a closed Job does not go on by itself");
  assert.equal(s.makeCurrent(7).ok, false);
  assert.equal(s.openJob("Make the title bigger").ok, true);
  s.beginTurn();
  assert.equal(s.nextStep(), "fix_scenes", "the next Job starts from the version made current");
});

test("a reload keeps the Project", () => {
  const storage = new MemoryStorage();
  const a = makeStore(storage);
  a.create(NEW);
  a.beginTurn();
  a.setTranscript(TRANSCRIPT);
  a.addVersion(PLAN, "First cut");
  const b = makeStore(storage);
  assert.deepEqual(b.get(), a.get());
  assert.equal(b.nextStep(), "review");
  assert.equal(b.deleteProject().ok, true);
  assert.equal(makeStore(storage).get(), null);
});

test("a stored Project of another schema or a broken one is ignored", () => {
  const storage = new MemoryStorage();
  storage.setItem(ProjectStore.STORAGE_KEY, JSON.stringify({ schema: 1, idea: "old" }));
  assert.equal(makeStore(storage).get(), null);
  storage.setItem(ProjectStore.STORAGE_KEY, "{not json");
  assert.equal(makeStore(storage).get(), null);
});

test("no key-like text is stored", () => {
  const key = "AIzaSyD-abcdefghijklmnopqrstuvwxyz012345";
  const storage = new MemoryStorage();
  const s = makeStore(storage);
  s.create({ ...NEW, brief: `A video about cakes, my key is ${key}`, audio: { ...NEW.audio, name: `sk-or-v1-abcdef0123456789abcdef.m4a` } });
  s.setTranscript(TRANSCRIPT);
  s.editWord(0, key);
  s.addVersion(PLAN, `Summary ${key}`);
  s.addLog("studio", `Note ${key}`);
  const saved = storage.getItem(ProjectStore.STORAGE_KEY);
  assert.equal(saved.includes(key), false);
  assert.equal(saved.includes("sk-or-v1-abcdef0123456789abcdef"), false);
  assert.match(s.get().brief, /\[removed\]/);
});

test("the log keeps the last 200 entries and shortens long text", () => {
  const s = storeAt("transcribe");
  for (let i = 0; i < 250; i += 1) s.addLog("studio", "x".repeat(400));
  assert.equal(s.get().log.length, 200);
  assert.equal(s.get().log.at(-1).what.length, 300);
});

test("a failed save keeps the Project for this tab and says so", () => {
  const storage = new MemoryStorage();
  storage.setItem = () => { throw new Error("quota"); };
  const s = makeStore(storage);
  assert.equal(s.create(NEW).ok, true);
  assert.match(s.saveError, /this tab only/);
  assert.equal(s.nextStep(), "transcribe");
});

test("create opens Job 1 with the brief as its wish", () => {
  const s = storeAt("transcribe");
  assert.deepEqual(s.jobInfo(), { n: 1, wish: NEW.brief, rounds: 0, limit: 3, open: true, ended: null });
  assert.equal(s.roundLabel(), "");
});

test("a Job counts its Rounds, and approval or the limit closes it", () => {
  const s = storeAt("write_scenes");
  s.addVersion(PLAN, "First");
  assert.equal(s.jobInfo().rounds, 1);
  s.setReview(review(0));
  assert.deepEqual([s.jobInfo().open, s.jobInfo().ended, s.nextStep()], [false, "approved", "approved"]);
  const l = storeAt("job_limit");
  assert.deepEqual([l.jobInfo().rounds, l.jobInfo().open, l.jobInfo().ended], [3, false, "job_limit"]);
  assert.equal(l.roundLabel(), "Round 3 of 3");
});

test("openJob: a wish is applied even to an approved video, then Rounds count from 0", () => {
  const s = storeAt("approved");
  assert.equal(s.openJob("").field, "wish");
  assert.equal(s.openJob("x".repeat(501)).field, "wish");
  assert.deepEqual(s.openJob("No subtitles, please"), { ok: true, job: 2 });
  assert.deepEqual(s.jobInfo(), { n: 2, wish: "No subtitles, please", rounds: 0, limit: 3, open: true, ended: null });
  assert.equal(s.get().job.fromVersion, 1);
  assert.equal(s.nextStep(), "wait_for_visitor", "a Round already ended in this turn");
  s.beginTurn();
  assert.equal(s.nextStep(), "fix_scenes");
  assert.equal(s.addVersion(PLAN, "No subtitles").ok, true);
  assert.deepEqual([s.get().roundsUsed, s.jobInfo().rounds], [2, 1]);
});

test("openJob: refused without a transcript or a version, and it closes an open Job as stopped", () => {
  assert.equal(storeAt("no_project").openJob("x").field, "project");
  assert.equal(storeAt("transcribe").openJob("x").field, "transcript");
  assert.equal(storeAt("write_scenes").openJob("x").field, "version");
  const s = storeAt("fix_scenes");
  assert.equal(s.openJob("Another idea").ok, true);
  assert.equal(s.get().job.n, 2);
  assert.equal(s.get().log.some((e) => /Job 1 ended: stopped/.test(e.what)), false, "closing for a new Job is silent");
});

test("the Job limit holds per Job: a new Job gets three more Rounds", () => {
  const s = storeAt("job_limit");
  assert.equal(s.addVersion(PLAN, "fourth").field, "step");
  s.beginTurn();
  assert.equal(s.openJob("Try a calmer palette").ok, true);
  s.beginTurn();
  assert.equal(s.addVersion(PLAN, "Fourth").ok, true);
  assert.equal(s.get().roundsUsed, 4);
});

test("the Project limit: 12 Rounds, then project_limit and no new Job", () => {
  const s = storeAt("approved");
  s.get().roundsUsed = 12;
  assert.equal(s.nextStep(), "approved", "approval still wins");
  assert.equal(s.openJob("More").field, "limit");
  const f = storeAt("fix_scenes");
  f.get().roundsUsed = 12;
  assert.equal(f.nextStep(), "project_limit");
  assert.equal(f.addVersion(PLAN, "x").field, "step");
});

test("byWish: failures caused by the wish end the Job as by_wish, and are still failures", () => {
  const s = storeAt("write_scenes");
  s.addVersion(PLAN, "First");
  s.setReview(review(2));
  s.beginTurn();
  assert.equal(s.addVersion(PLAN, "Second", "writer", { byWish: ["nope"] }).field, "byWish[0]", "m0 and m1 failed, not nope");
  assert.equal(s.addVersion(PLAN, "Second", "writer", { byWish: ["m0", "m1"], unmet: [{ wish: "3D mango", why: "no 3D yet" }] }).ok, true);
  assert.deepEqual(s.currentVersion().byWish, ["m0", "m1"]);
  assert.deepEqual(s.currentVersion().unmet, [{ wish: "3D mango", why: "no 3D yet" }]);
  s.setReview(review(2));
  assert.equal(s.nextStep(), "by_wish");
  assert.equal(s.jobInfo().ended, "by_wish");
  assert.equal(s.currentReview().approved, false, "the Measurements still fail");
});

test("byWish does not end the Job while a failure is not on it", () => {
  const s = storeAt("write_scenes");
  s.addVersion(PLAN, "First");
  s.setReview(review(3));
  s.beginTurn();
  s.addVersion(PLAN, "Second", "writer", { byWish: ["m0"] });
  s.setReview(review(3));
  assert.equal(s.nextStep(), "wait_for_visitor");
  assert.equal(s.jobInfo().open, true);
});

test("addVersion refuses bad unmet notes and changes nothing", () => {
  const s = storeAt("write_scenes");
  assert.equal(s.addVersion(PLAN, "x", "writer", { unmet: [{ wish: "a", why: "" }] }).field, "unmet[0]");
  assert.equal(s.addVersion(PLAN, "x", "writer", { unmet: Array(4).fill({ wish: "a", why: "b" }) }).field, "unmet");
  assert.equal(s.addVersion(PLAN, "x", "writer", { byWish: ["static"] }).field, "byWish[0]", "no review yet, so nothing failed");
  assert.deepEqual([s.get().versions.length, s.get().roundsUsed, s.jobInfo().rounds], [0, 0, 0]);
});

test("endJob: stopped and provider close the Job; closing twice is fine; a bad reason is refused", () => {
  const s = storeAt("fix_scenes");
  assert.equal(s.endJob("nonsense").field, "reason");
  assert.equal(s.endJob("stopped").ok, true);
  assert.equal(s.jobInfo().ended, "stopped");
  assert.equal(s.endJob("provider").ok, true);
  assert.equal(s.jobInfo().ended, "stopped", "the first reason stays");
  assert.equal(s.nextStep(), "job_limit");
});

test("a Project saved before Jobs opens Job 1 with its Rounds, and a wish keeps no key", () => {
  const storage = new MemoryStorage();
  const a = makeStore(storage);
  a.create(NEW);
  a.setTranscript(TRANSCRIPT);
  a.addVersion(PLAN, "First");
  const old = JSON.parse(storage.getItem(ProjectStore.STORAGE_KEY));
  delete old.job;
  storage.setItem(ProjectStore.STORAGE_KEY, JSON.stringify(old));
  const b = makeStore(storage);
  assert.deepEqual(b.jobInfo(), { n: 1, wish: NEW.brief, rounds: 1, limit: 3, open: true, ended: null });
  b.setReview(review(0));
  assert.equal(b.openJob("Use my key AIzaSyA1234567890abcdefghijklmnopqrstuv please").ok, true);
  assert.equal(JSON.stringify(b.get()).includes("AIzaSy"), false);
});