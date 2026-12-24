// The Project store: the one Project in this browser, its transcript, versions, reviews
// and log, and the next step, decided in code. See design.md "Project data" and "The next
// step is decided in code". No DOM: Node tests pass their own storage and clock. The audio
// itself lives in js/audio-store.js; the Project keeps only its name, size and length.

/**
 * Keeps the Project and saves it under STORAGE_KEY after every change.
 *
 * Every method that changes the Project returns {ok: true, ...} or {ok: false, reason,
 * field}, changes nothing when it refuses, and never throws for bad input. A "change"
 * event fires after each accepted change.
 */
export class ProjectStore extends EventTarget {
  static STORAGE_KEY = "grumble.project.v2";
  static SCHEMA = 2;
  static BRIEF_MIN = 10;
  static BRIEF_MAX = 500;
  static SUMMARY_MAX = 140;
  static JOB_ROUND_LIMIT = 3;
  static PROJECT_ROUND_LIMIT = 12;
  static WISH_MAX = 500;
  static UNMET_MAX = 3;
  static UNMET_TEXT_MAX = 120;
  static BY_WISH_MAX = 20;
  static MAX_VERSIONS = 20;
  static COMPLAINTS_MAX = 5;
  static COMPLAINT_TEXT_MAX = 200;
  static LOG_MAX = 200;
  static LOG_TEXT_MAX = 300;
  static PLAN_MAX_BYTES = 32 * 1024;
  static WORD_MAX = 5000;
  static WORD_TEXT_MAX = 60;
  static FORMATS = ["vertical", "horizontal"];

  /** Who may appear in the log and as a version's author. */
  static ACTORS = ["visitor", "studio_lead", "writer", "customer", "studio"];

  /** Steps in which storing a version is allowed. Each starts a Round. */
  static STORE_STEPS = ["write_scenes", "fix_scenes"];

  /** Steps that end a Job: the page stops working and reports. */
  static END_STEPS = ["approved", "by_wish", "job_limit", "project_limit"];

  /** Why a Job ended. */
  static JOB_ENDS = ["approved", "by_wish", "job_limit", "project_limit", "stopped", "provider"];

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
   * The next step, from the table in the creative-autopilot design. Computed here, never
   * by a model. The first row that holds wins.
   *
   * :return: One of no_project, transcribe, write_scenes, review, fix_scenes,
   *   wait_for_visitor, approved, by_wish, job_limit, project_limit.
   */
  nextStep() {
    const p = this.project;
    if (!p) return "no_project";
    if (!p.transcript) return "transcribe";
    if (!p.versions.length) return "write_scenes";
    const review = this.currentReview();
    if (!review) return "review";
    const job = p.job;
    // A Wish that no Round has applied yet is applied, even to an approved video.
    if (job?.open && job.rounds === 0) {
      if (p.roundsUsed >= ProjectStore.PROJECT_ROUND_LIMIT) return "project_limit";
      return p.lastRoundTurn === p.turn ? "wait_for_visitor" : "fix_scenes";
    }
    if (review.approved) return "approved";
    const byWish = this.currentVersion().byWish || [];
    if (review.measurements.filter((m) => !m.pass).every((m) => byWish.includes(m.id))) return "by_wish";
    if (p.roundsUsed >= ProjectStore.PROJECT_ROUND_LIMIT) return "project_limit";
    if (!job?.open || job.rounds >= ProjectStore.JOB_ROUND_LIMIT) return "job_limit";
    if (p.lastRoundTurn === p.turn) return "wait_for_visitor";
    return "fix_scenes";
  }
  /** :return: The current version, or null. */
  currentVersion() {
    const p = this.project;
    return p ? p.versions.find((v) => v.n === p.current) || null : null;
  }

  /** :return: The current version's review, or null. */
  currentReview() {
    return this.currentVersion()?.review ?? null;
  }

  /** :return: Such as "Round 2 of 3" for the open Job, or "" when it has run no Round. */
  roundLabel() {
    const job = this.project?.job;
    return job && job.rounds ? `Round ${job.rounds} of ${ProjectStore.JOB_ROUND_LIMIT}` : "";
  }

  /** :return: {n, wish, rounds, limit, open, ended} of the current Job, or null. */
  jobInfo() {
    const job = this.project?.job;
    return job ? { n: job.n, wish: job.wish, rounds: job.rounds, limit: ProjectStore.JOB_ROUND_LIMIT, open: job.open, ended: job.ended } : null;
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
   * Start a new Project, replacing the current one. The page asks the visitor to confirm
   * before it replaces one, and keeps the audio in the audio store under the returned id.
   *
   * :param brief: 10 to 500 characters on what the video is about.
   * :param format: "vertical" or "horizontal".
   * :param audio: {name, bytes, seconds} of the visitor's recording.
   * :return: {ok: true, id} or a refusal.
   */
  create({ brief, format, audio } = {}) {
    if (typeof brief !== "string") return refuse("brief", "The brief must be text.");
    const text = ProjectStore.redact(brief.trim());
    if (text.length < ProjectStore.BRIEF_MIN || text.length > ProjectStore.BRIEF_MAX) {
      return refuse("brief", `Describe the video in ${ProjectStore.BRIEF_MIN} to ${ProjectStore.BRIEF_MAX} characters; this is ${text.length}.`);
    }
    if (!ProjectStore.FORMATS.includes(format)) return refuse("format", "The format must be vertical or horizontal.");
    if (!audio || typeof audio.name !== "string" || !Number.isFinite(audio.bytes) || audio.bytes <= 0
      || !Number.isFinite(audio.seconds) || audio.seconds <= 0) {
      return refuse("audio", "The audio needs a name, a size and a length.");
    }
    this.project = {
      schema: ProjectStore.SCHEMA,
      id: "p_" + Math.floor(this.random() * 36 ** 8).toString(36).padStart(8, "0"),
      brief: text,
      format,
      audio: { name: ProjectStore.redact(audio.name).slice(0, 120), bytes: Math.round(audio.bytes), seconds: Math.round(audio.seconds * 100) / 100 },
      createdAt: this.stamp(),
      transcript: null,
      versions: [],
      current: null,
      roundsUsed: 0,
      job: { n: 1, wish: text, rounds: 0, fromVersion: null, open: true, ended: null },
      roundOpen: false,
      turn: 0,
      lastRoundTurn: null,
      log: [],
    };
    this.log("visitor", "Started a project", ["brief", "format", "audio"]);
    this.commit();
    return { ok: true, id: this.project.id };
  }

  /**
   * Store the words found in the audio. Replaces an earlier transcript. Words are
   * numbered from 0 in order, with times in seconds that do not go backwards.
   *
   * :param transcript: {language, words: [{i, text, start, end}]}.
   * :return: {ok: true, words} or a refusal with the first problem's path.
   */
  setTranscript(transcript) {
    const p = this.project;
    if (!p) return refuse("project", "There is no project yet.");
    if (!transcript || typeof transcript !== "object" || typeof transcript.language !== "string"
      || !/^[a-z]{2,3}$/.test(transcript.language) || !Array.isArray(transcript.words)) {
      return refuse("transcript", "The transcript needs a language code and a list of words.");
    }
    const { words } = transcript;
    if (!words.length) return refuse("transcript.words", "No speech found.");
    if (words.length > ProjectStore.WORD_MAX) return refuse("transcript.words", `At most ${ProjectStore.WORD_MAX} words.`);
    const kept = [];
    let last = 0;
    for (let k = 0; k < words.length; k += 1) {
      const w = words[k];
      const path = `transcript.words[${k}]`;
      if (!w || typeof w !== "object" || w.i !== k) return refuse(path, `Word ${k} must be numbered ${k}.`);
      const text = typeof w.text === "string" ? w.text.trim() : "";
      if (!text || text.length > ProjectStore.WORD_TEXT_MAX) return refuse(`${path}.text`, `A word has 1 to ${ProjectStore.WORD_TEXT_MAX} characters.`);
      if (!Number.isFinite(w.start) || !Number.isFinite(w.end) || w.start < last || w.end < w.start) {
        return refuse(`${path}.start`, "Word times must be in seconds and must not go backwards.");
      }
      last = w.start;
      kept.push({ i: k, text, start: round2(w.start), end: round2(w.end) });
    }
    p.transcript = { language: transcript.language, words: kept };
    this.log("studio", `Found ${kept.length} words`, ["transcript"]);
    this.commit();
    return { ok: true, words: kept.length };
  }

  /**
   * Correct one word's text. The times never change.
   *
   * :param i: The word's number.
   * :param text: The new text, 1 to 60 characters.
   * :return: {ok: true} or a refusal.
   */
  editWord(i, text, by = "visitor") {
    const word = this.project?.transcript?.words[i];
    if (!word) return refuse("i", `There is no word ${i}.`);
    const next = typeof text === "string" ? ProjectStore.redact(text.trim()) : "";
    if (!next || next.length > ProjectStore.WORD_TEXT_MAX) return refuse("text", `A word has 1 to ${ProjectStore.WORD_TEXT_MAX} characters.`);
    word.text = next;
    this.log(by, `Corrected word ${i}`, ["transcript"]);
    this.commit();
    return { ok: true };
  }

  /**
   * Store a new version and make it current. Allowed in write_scenes and fix_scenes, where
   * it starts a Round. The plan is checked for the scene vocabulary by the site action
   * before it gets here (task 4 and task 7); the store only keeps it within its size.
   *
   * :param plan: The Scene plan, an object.
   * :param summary: One line on what changed, up to 140 characters.
   * :param by: Who wrote it.
   * :param notes.unmet: Up to 3 of {wish, why}: parts of the Wish this plan could not do.
   * :param notes.byWish: Ids of Measurements that failed in the last review because of the
   *   Wish, such as "silent_text" after "no subtitles".
   * :return: {ok: true, version, round} or a refusal.
   */
  addVersion(plan, summary, by = "writer", notes = {}) {
    const p = this.project;
    if (!p) return refuse("project", "There is no project yet.");
    const step = this.nextStep();
    if (!ProjectStore.STORE_STEPS.includes(step)) return refuse("step", ProjectStore.cannotStore(step));
    if (typeof summary !== "string" || !summary.trim() || summary.trim().length > ProjectStore.SUMMARY_MAX) {
      return refuse("summary", `summary must be one line of 1 to ${ProjectStore.SUMMARY_MAX} characters on what changed.`);
    }
    if (!plan || typeof plan !== "object" || Array.isArray(plan)) return refuse("plan", "The plan must be an object.");
    const copy = structuredClone(plan);
    if (JSON.stringify(copy).length > ProjectStore.PLAN_MAX_BYTES) {
      return refuse("plan", `The plan is over ${ProjectStore.PLAN_MAX_BYTES / 1024} KB.`);
    }
    if (p.versions.length >= ProjectStore.MAX_VERSIONS) {
      return refuse("plan", `This project already has ${ProjectStore.MAX_VERSIONS} versions, the most it keeps. The visitor can start a new project.`);
    }
    if (p.roundsUsed >= ProjectStore.PROJECT_ROUND_LIMIT) return refuse("step", ProjectStore.cannotStore("project_limit"));
    if (!p.job?.open || p.job.rounds >= ProjectStore.JOB_ROUND_LIMIT) return refuse("step", ProjectStore.cannotStore("job_limit"));
    if (p.lastRoundTurn === p.turn) return refuse("step", ProjectStore.cannotStore("wait_for_visitor"));
    const checked = this.checkNotes(notes);
    if (!checked.ok) return checked;
    p.roundsUsed += 1;
    p.job.rounds += 1;
    p.roundOpen = true;
    const n = p.versions.reduce((max, v) => Math.max(max, v.n), 0) + 1;
    const text = ProjectStore.redact(summary.trim());
    p.versions.push({ n, plan: copy, summary: text, by, round: p.roundsUsed, at: this.stamp(), review: null, unmet: checked.unmet, byWish: checked.byWish });
    p.current = n;
    this.log(by, `Stored version ${n}, starting round ${p.roundsUsed}: ${text}`, ["versions", "current"]);
    this.commit();
    return { ok: true, version: n, round: p.roundsUsed };
  }

  /**
   * Check the Writer's notes on a new version. byWish may only name Measurements that
   * failed in the current version's review, so the Writer cannot excuse what it did not
   * measure.
   *
   * :return: {ok: true, unmet, byWish} or a refusal with the first problem's field.
   */
  checkNotes(notes) {
    const { unmet = [], byWish = [] } = notes || {};
    if (!Array.isArray(unmet) || unmet.length > ProjectStore.UNMET_MAX) {
      return refuse("unmet", `unmet lists up to ${ProjectStore.UNMET_MAX} of {wish, why}.`);
    }
    const keptUnmet = [];
    for (let k = 0; k < unmet.length; k += 1) {
      const u = unmet[k];
      const wish = typeof u?.wish === "string" ? ProjectStore.redact(u.wish.trim()) : "";
      const why = typeof u?.why === "string" ? ProjectStore.redact(u.why.trim()) : "";
      if (!wish || !why || wish.length > ProjectStore.UNMET_TEXT_MAX || why.length > ProjectStore.UNMET_TEXT_MAX) {
        return refuse(`unmet[${k}]`, `Each unmet item needs a wish and a why of 1 to ${ProjectStore.UNMET_TEXT_MAX} characters.`);
      }
      keptUnmet.push({ wish, why });
    }
    if (!Array.isArray(byWish) || byWish.length > ProjectStore.BY_WISH_MAX) {
      return refuse("byWish", "byWish lists Measurement ids.");
    }
    const failed = new Set((this.currentReview()?.measurements || []).filter((m) => !m.pass).map((m) => m.id));
    const keptBy = [];
    for (let k = 0; k < byWish.length; k += 1) {
      if (typeof byWish[k] !== "string" || !failed.has(byWish[k])) {
        return refuse(`byWish[${k}]`, `"${byWish[k]}" did not fail in the last review. Name only Measurements that failed.`);
      }
      if (!keptBy.includes(byWish[k])) keptBy.push(byWish[k]);
    }
    return { ok: true, unmet: keptUnmet, byWish: keptBy };
  }

  /**
   * Store the review of the current version. It ends the Round in progress, if any, in
   * this turn. Code decides approval: `approved` must match `failed === 0`.
   *
   * :param review: {approved, failed, total, measurements, complaints?}.
   * :return: {ok: true, roundEnded} or a refusal.
   */
  setReview(review, by = "studio") {
    const p = this.project;
    const v = this.currentVersion();
    if (!p || !v) return refuse("version", "There is no version to review yet.");
    if (!review || typeof review !== "object" || !Array.isArray(review.measurements)
      || !Number.isInteger(review.failed) || !Number.isInteger(review.total)
      || review.failed < 0 || review.failed > review.total || review.total !== review.measurements.length) {
      return refuse("review", "The review must have whole failed and total counts and one Measurement each.");
    }
    if (review.approved !== (review.failed === 0)) {
      return refuse("review", "A version is approved exactly when no Measurement fails.");
    }
    v.review = { ...structuredClone(review), complaints: Array.isArray(review.complaints) ? structuredClone(review.complaints) : [] };
    const roundEnded = p.roundOpen;
    if (roundEnded) {
      p.roundOpen = false;
      p.lastRoundTurn = p.turn;
    }
    this.log(by, `Reviewed version ${v.n}: ${review.failed} of ${review.total} Measurements fail`, ["versions"]);
    // The Job ends when the review leaves nothing more to do. The Autopilot reads this.
    const step = this.nextStep();
    if (p.job?.open && ProjectStore.END_STEPS.includes(step)) this.closeJob(step, by);
    this.commit();
    return { ok: true, roundEnded };
  }

  /**
   * Store the Customer's complaints on the current version's review. Each complaint names
   * a Measurement of that review that failed: the Customer cannot complain about a passed
   * or unknown one. Replaces earlier complaints.
   *
   * :param complaints: Up to 5 of {measurement, text}, one per Measurement.
   * :return: {ok: true, saved} or a refusal with the first problem's path.
   */
  setComplaints(complaints, by = "customer") {
    const review = this.currentReview();
    if (!review) return refuse("review", "There is no review of the current version yet. The review is made by review_video.");
    if (!Array.isArray(complaints) || complaints.length < 1 || complaints.length > ProjectStore.COMPLAINTS_MAX) {
      return refuse("complaints", `complaints must list 1 to ${ProjectStore.COMPLAINTS_MAX} complaints.`);
    }
    const kept = [];
    for (let k = 0; k < complaints.length; k += 1) {
      const c = complaints[k];
      const path = `complaints[${k}]`;
      if (!c || typeof c !== "object" || typeof c.measurement !== "string") {
        return refuse(`${path}.measurement`, "Each complaint needs a measurement id and a text.");
      }
      const m = review.measurements.find((x) => x.id === c.measurement);
      if (!m) return refuse(`${path}.measurement`, `There is no Measurement "${c.measurement}" in this review.`);
      if (m.pass) return refuse(`${path}.measurement`, `The Measurement "${c.measurement}" passed. Complain only about Measurements that failed.`);
      if (kept.some((x) => x.measurement === m.id)) return refuse(`${path}.measurement`, `"${m.id}" already has a complaint.`);
      const text = typeof c.text === "string" ? ProjectStore.redact(c.text.trim()) : "";
      if (!text || text.length > ProjectStore.COMPLAINT_TEXT_MAX) {
        return refuse(`${path}.text`, `text must be 1 to ${ProjectStore.COMPLAINT_TEXT_MAX} characters.`);
      }
      kept.push({ measurement: m.id, text, time: m.time });
    }
    review.complaints = kept;
    this.log(by, `Worded ${kept.length} complaint${kept.length === 1 ? "" : "s"} on version ${this.currentVersion().n}`, ["versions"]);
    this.commit();
    return { ok: true, saved: kept.length };
  }

  /**
   * Open a new Job for a change the visitor asked for. It closes an open Job as "stopped"
   * and starts from the current version. The first Job opens with the Project, so it is
   * refused before the first version.
   *
   * :param wish: What the visitor wants, 1 to 500 characters.
   * :return: {ok: true, job} or a refusal.
   */
  openJob(wish, by = "studio_lead") {
    const p = this.project;
    if (!p) return refuse("project", "There is no project yet.");
    if (!p.transcript) return refuse("transcript", "The page is still finding the words. Wait for the transcript.");
    if (!p.versions.length) return refuse("version", "There is no video yet. The first job is already open: write the scenes.");
    const text = typeof wish === "string" ? ProjectStore.redact(wish.trim()) : "";
    if (!text || text.length > ProjectStore.WISH_MAX) return refuse("wish", `The wish must be 1 to ${ProjectStore.WISH_MAX} characters.`);
    if (p.roundsUsed >= ProjectStore.PROJECT_ROUND_LIMIT) return refuse("limit", ProjectStore.cannotStore("project_limit"));
    if (p.job?.open) this.closeJob("stopped", by, false);
    const n = (p.job?.n || 0) + 1;
    p.job = { n, wish: text, rounds: 0, fromVersion: p.current, open: true, ended: null };
    this.log(by, `Started job ${n}: ${text}`, ["job"]);
    this.commit();
    return { ok: true, job: n };
  }

  /**
   * Close the open Job. Called by the Autopilot for "stopped" and "provider", and by
   * setReview for the rest.
   *
   * :param reason: One of JOB_ENDS.
   * :return: {ok: true} or a refusal. Closing a closed Job is accepted and changes nothing.
   */
  endJob(reason, by = "studio") {
    if (!this.project?.job) return refuse("job", "There is no job.");
    if (!ProjectStore.JOB_ENDS.includes(reason)) return refuse("reason", `reason must be one of ${ProjectStore.JOB_ENDS.join(", ")}.`);
    if (this.project.job.open) {
      this.closeJob(reason, by);
      this.commit();
    }
    return { ok: true };
  }

  closeJob(reason, by, log = true) {
    const job = this.project.job;
    job.open = false;
    job.ended = reason;
    if (log) this.log(by, `Job ${job.n} ended: ${reason}`, ["job"]);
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
   * Add an entry to the Activity log, keeping the last LOG_MAX. Text is shortened and
   * anything that looks like a key is removed.
   *
   * :param who: One of ACTORS, or an action name such as "website_review_video".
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

  /** Add a log entry and save. For the page and the trace wiring. */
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
      if (!ProjectStore.looksValid(p)) return null;
      // A Project saved before Jobs existed opens Job 1 with the Rounds it already used.
      if (!p.job || typeof p.job !== "object") {
        p.job = { n: 1, wish: p.brief, rounds: p.roundsUsed, fromVersion: null, open: true, ended: null };
      }
      return p;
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
      && typeof p.id === "string" && typeof p.brief === "string"
      && ProjectStore.FORMATS.includes(p.format) && !!p.audio && typeof p.audio === "object"
      && Array.isArray(p.versions) && Array.isArray(p.log)
      && Number.isInteger(p.turn) && Number.isInteger(p.roundsUsed);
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
      case "no_project": return "There is no project yet.";
      case "transcribe": return "The page is still finding the words. Wait for the transcript.";
      case "review": return "The current version has not been reviewed yet. Review it first.";
      case "wait_for_visitor": return "A round already ended in this message. Report the results and wait for the visitor's next message.";
      case "approved": return "The video is approved. Nothing to fix.";
      case "by_wish": return "What still fails comes from the visitor's own wish. Nothing more to fix.";
      case "job_limit": return "This job used its rounds, or it ended. A new change from the visitor starts a new job.";
      case "project_limit": return `This project used its ${ProjectStore.PROJECT_ROUND_LIMIT} rounds. The visitor can start a new video.`;
      default: return `No version can be saved in the ${step} step.`;
    }
  }
}

function refuse(field, reason) {
  return { ok: false, reason, field };
}

function round2(x) {
  return Math.round(x * 100) / 100;
}
