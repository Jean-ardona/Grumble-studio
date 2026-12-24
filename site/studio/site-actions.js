// Registers Grumble Studio's operations with the agent runtime.
// agent-manifest.json loads this module through "actions.module". Only the names in
// "actions.agentTools" become model tools, called website_<name>.
//
// Each action is a thin wrapper over the modules in js/: the Project store decides what
// may change and the next step, the Scene vocabulary checks what the Writer sends, and
// the Measurements decide what the Customer may complain about. See design.md "Site
// actions". Every action returns {ok: false, reason, field} for input it cannot use,
// changes nothing then, and never throws for bad input. None is irreversible: the visitor
// can make an earlier version current, and deletes a Project only with a page button.
import { store } from "./js/app-state.js";
import { ProjectStore } from "./js/project-store.js";
import { SceneVocabulary } from "./js/scene-vocabulary.js";
import { Measure } from "./js/measure.js";

const V = SceneVocabulary;

const SUMMARY = { type: "string", maxLength: 140, description: "One line on what changed, for the visitor." };

const ELEMENT = {
  type: "object",
  additionalProperties: false,
  required: ["kind", "slot"],
  properties: {
    kind: { type: "string", enum: V.KINDS },
    slot: { type: "string", enum: V.SLOTS },
    text: { type: "string", maxLength: V.TEXT_MAX },
    items: { type: "array", minItems: V.ITEMS_MIN, maxItems: V.ITEMS_MAX, items: { type: "string", maxLength: V.ITEM_MAX } },
    reveal: { type: "array", maxItems: V.ITEMS_MAX, items: { type: "integer", minimum: 0, maximum: 5000 } },
    value: { type: "number", minimum: -1e9, maximum: 1e9 },
    label: { type: "string", maxLength: V.LABEL_MAX },
    icon: { type: "string", enum: V.ICONS },
    shape: { type: "string", enum: V.SHAPES },
    size: { type: "string", enum: V.SIZES },
    enter: { type: "string", enum: V.ENTERS },
    color: { type: "string", enum: V.COLORS },
    at: { type: "integer", minimum: 0, maximum: 5000 },
  },
};

const SCENE = {
  type: "object",
  additionalProperties: false,
  required: ["id", "from", "to", "layout", "elements"],
  properties: {
    id: { type: "string", maxLength: 20 },
    from: { type: "integer", minimum: 0, maximum: 5000, description: "First word number." },
    to: { type: "integer", minimum: 0, maximum: 5000, description: "Last word number, inclusive." },
    layout: { type: "string", enum: V.LAYOUTS },
    background: { type: "string", enum: V.BACKGROUNDS },
    elements: { type: "array", maxItems: V.ELEMENTS_MAX, items: ELEMENT },
  },
};

const SUBTITLES = {
  type: "object",
  additionalProperties: false,
  required: ["style", "position", "size"],
  properties: {
    style: { type: "string", enum: V.STYLES },
    position: { type: "string", enum: V.POSITIONS },
    size: { type: "string", enum: V.SIZES },
  },
};

/**
 * Describes the site's operations as actions the agents can call.
 */
export class SiteActions {
  /** Longest run of words get_transcript returns. */
  static TRANSCRIPT_MAX = 600;

  /**
   * Register every site action with the runtime.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    for (const definition of SiteActions.definitions()) {
      actions.register(definition);
    }
  }

  /** :return: The eight action definitions. */
  static definitions() {
    const none = { type: "object", additionalProperties: false, properties: {} };
    return [
      {
        name: "get_project",
        description: "Read the project: brief, format, audio length, word count, next_step (follow it), round, the current version and its review summary. Call it first in every turn.",
        effect: "read",
        inputSchema: none,
        execute: SiteActions.safe(SiteActions.getProject),
      },
      {
        name: "get_transcript",
        description: `Read the words of the audio as lines: word number, time, word. Up to ${SiteActions.TRANSCRIPT_MAX} words per call; give from and to (word numbers) to read a part.`,
        effect: "read",
        inputSchema: {
          type: "object",
          additionalProperties: false,
          properties: {
            from: { type: "integer", minimum: 0, maximum: 5000 },
            to: { type: "integer", minimum: 0, maximum: 5000 },
          },
        },
        execute: SiteActions.safe(SiteActions.getTranscript),
      },
      {
        name: "get_plan",
        description: "Read the current version's Scene plan, and each scene as one plain line.",
        effect: "read",
        inputSchema: none,
        execute: SiteActions.safe(SiteActions.getPlan),
      },
      {
        name: "write_scenes",
        description: "Store a whole Scene plan as a new version. Call it only when the visitor asks to build and next_step is write_scenes or fix_scenes. Every word must be in a scene. Returns the version, or the first problem's path; nothing is stored then, and you may try again.",
        effect: "write",
        inputSchema: {
          type: "object",
          additionalProperties: false,
          required: ["plan", "summary"],
          properties: {
            plan: {
              type: "object",
              additionalProperties: false,
              required: ["palette", "subtitles", "scenes"],
              properties: {
                palette: { type: "string", enum: V.PALETTES },
                subtitles: SUBTITLES,
                scenes: { type: "array", minItems: V.SCENES_MIN, maxItems: V.SCENES_MAX, items: SCENE },
              },
            },
            summary: SUMMARY,
          },
        },
        execute: SiteActions.safe(SiteActions.writeScenes),
      },
      {
        name: "edit_scenes",
        description: "Store a fixed version by replacing scenes of the current plan by id, and optionally the palette or the subtitles. Call it only when the visitor asks to build and next_step is fix_scenes. Each scene replaces the one with the same id. Nothing changes if any part is refused.",
        effect: "write",
        inputSchema: {
          type: "object",
          additionalProperties: false,
          required: ["scenes"],
          properties: {
            scenes: { type: "array", minItems: 1, maxItems: 10, items: SCENE },
            palette: { type: "string", enum: V.PALETTES },
            subtitles: SUBTITLES,
            summary: SUMMARY,
          },
        },
        execute: SiteActions.safe(SiteActions.editScenes),
      },
      {
        name: "review_video",
        description: "Measure the current version in code and store the review. Call it only when the visitor asks to build and next_step is review. Returns whether it is approved and each failed Measurement with its time, what was expected and what was seen.",
        effect: "write",
        inputSchema: none,
        execute: SiteActions.safe(SiteActions.reviewVideo),
      },
      {
        name: "get_review",
        description: "Read the current review: the Measurements that failed, with time, expected and seen, the ones that passed, and any complaints already saved.",
        effect: "read",
        inputSchema: none,
        execute: SiteActions.safe(SiteActions.getReview),
      },
      {
        name: "save_complaints",
        description: "Save the Customer's complaints on the current review. Call it only when the visitor asks to build and a review exists. Each complaint names one Measurement that failed; a passed or unknown Measurement is refused and nothing is saved.",
        effect: "write",
        inputSchema: {
          type: "object",
          additionalProperties: false,
          required: ["complaints"],
          properties: {
            complaints: {
              type: "array",
              minItems: 1,
              maxItems: ProjectStore.COMPLAINTS_MAX,
              items: {
                type: "object",
                additionalProperties: false,
                required: ["measurement", "text"],
                properties: {
                  measurement: { type: "string", enum: Measure.KINDS },
                  text: { type: "string", maxLength: ProjectStore.COMPLAINT_TEXT_MAX },
                },
              },
            },
          },
        },
        execute: SiteActions.safe(SiteActions.saveComplaints),
      },
    ];
  }

  /**
   * Wrap an action so that an unexpected failure becomes a refusal, never a throw.
   *
   * :param fn: The action's function.
   * :return: An async function that always returns plain data.
   */
  static safe(fn) {
    return async (args) => {
      try {
        return await fn(args && typeof args === "object" && !Array.isArray(args) ? args : {});
      } catch (error) {
        console.error(`Site action failed: ${fn.name}`, error);
        return { ok: false, reason: "The studio could not do this. Nothing changed.", field: null };
      }
    };
  }

  static noProject() {
    return { ok: false, reason: "There is no project yet. Ask the visitor to add their audio and describe the video.", field: "project", next_step: "no_project" };
  }

  static noTranscript() {
    return { ok: false, reason: "The audio has no transcript yet, so there is nothing to plan against.", field: "transcript", next_step: store.nextStep() };
  }

  /** Log a refusal, so the visitor sees it in the Activity log. */
  static refused(by, what, result) {
    store.addLog(by, `${what} refused: ${result.reason}`);
    return result;
  }

  static isObject(x) {
    return !!x && typeof x === "object" && !Array.isArray(x);
  }

  // Reading

  static getProject() {
    if (!store.get()) return SiteActions.noProject();
    return { ok: true, ...SiteActions.projectView() };
  }

  /** What get_project returns: the Project without the words or the plan. */
  static projectView() {
    const p = store.get();
    const v = store.currentVersion();
    const review = store.currentReview();
    return {
      next_step: store.nextStep(),
      brief: p.brief,
      format: p.format,
      audio_seconds: p.audio.seconds,
      words: p.transcript ? p.transcript.words.length : 0,
      round: store.jobInfo().rounds,
      round_limit: ProjectStore.JOB_ROUND_LIMIT,
      version: v ? { n: v.n, summary: v.summary, scenes: v.plan.scenes.length } : null,
      review: review ? SiteActions.reviewSummary(v.n, review) : null,
    };
  }

  /** The failed Measurements of a review, by kind. */
  static failures(review) {
    return review.measurements.filter((m) => !m.pass).map(({ id, time, count, expected, seen }) => ({ id, time, count, expected, seen }));
  }

  static reviewSummary(version, review) {
    return { version, approved: review.approved, failed: review.failed, total: review.total, failures: SiteActions.failures(review) };
  }

  static getTranscript({ from, to }) {
    const p = store.get();
    if (!p) return SiteActions.noProject();
    if (!p.transcript) return SiteActions.noTranscript();
    const words = p.transcript.words;
    for (const [key, value] of [["from", from], ["to", to]]) {
      if (value !== undefined && !Number.isInteger(value)) return { ok: false, reason: `${key} must be a whole word number.`, field: key };
    }
    const first = from ?? 0;
    const last = Math.min(to ?? words.length - 1, words.length - 1);
    if (first < 0 || first >= words.length) {
      return { ok: false, reason: `from is ${first}, but the transcript has words 0 to ${words.length - 1}.`, field: "from" };
    }
    if (last < first) return { ok: false, reason: `to (${last}) comes before from (${first}).`, field: "to" };
    const end = Math.min(last, first + SiteActions.TRANSCRIPT_MAX - 1);
    const lines = words.slice(first, end + 1).map((w) => `${w.i} ${SiteActions.time(w.start)} ${w.text}`);
    return { ok: true, language: p.transcript.language, total: words.length, from: first, to: end, truncated: end < last, lines: lines.join("\n") };
  }

  /** :return: Seconds as m:ss.cc, such as 0:04.20. */
  static time(seconds) {
    const total = Math.round(seconds * 100);
    const m = Math.floor(total / 6000);
    const s = (total % 6000) / 100;
    return `${m}:${s.toFixed(2).padStart(5, "0")}`;
  }

  static getPlan() {
    if (!store.get()) return SiteActions.noProject();
    const v = store.currentVersion();
    if (!v) return { ok: false, reason: "There is no version yet.", field: "version", next_step: store.nextStep() };
    return { ok: true, version: v.n, plan: v.plan, lines: v.plan.scenes.map((s) => V.line(s)) };
  }

  static getReview() {
    if (!store.get()) return SiteActions.noProject();
    const v = store.currentVersion();
    const review = store.currentReview();
    if (!v || !review) return { ok: false, reason: "There is no review of the current version yet. review_video makes it.", field: "review", next_step: store.nextStep() };
    return {
      ok: true,
      ...SiteActions.reviewSummary(v.n, review),
      passed: review.measurements.filter((m) => m.pass).map((m) => m.id),
      complaints: review.complaints.map(({ measurement, text }) => ({ measurement, text })),
    };
  }

  // Writing

  static writeScenes({ plan, summary }) {
    const p = store.get();
    if (!p) return SiteActions.noProject();
    if (!p.transcript) return SiteActions.noTranscript();
    const stepProblem = SiteActions.stepProblem();
    if (stepProblem) return SiteActions.refused("writer", "Plan", stepProblem);
    const checked = V.validate(plan, p.transcript);
    if (!checked.ok) return SiteActions.refused("writer", "Plan", { ok: false, reason: checked.reason, field: checked.field });
    return SiteActions.store(checked.plan, summary);
  }

  static editScenes({ scenes, palette, subtitles, summary }) {
    const p = store.get();
    if (!p) return SiteActions.noProject();
    const v = store.currentVersion();
    if (!v) return { ok: false, reason: "There is no version to edit yet. Use write_scenes.", field: "scenes", next_step: store.nextStep() };
    const stepProblem = SiteActions.stepProblem();
    if (stepProblem) return SiteActions.refused("writer", "Edit", stepProblem);
    const applied = SiteActions.applyEdits(v.plan, scenes, palette, subtitles);
    if (!applied.ok) return SiteActions.refused("writer", "Edit", applied);
    const checked = V.validate(applied.plan, p.transcript);
    if (!checked.ok) return SiteActions.refused("writer", "Edit", { ok: false, reason: checked.reason, field: checked.field });
    const text = typeof summary === "string" && summary.trim() ? summary : `Changed ${scenes.map((s) => s.id).join(", ")}`;
    return SiteActions.store(checked.plan, text, "Edit");
  }

  /**
   * Apply scene replacements to a copy of a plan.
   *
   * :return: {ok: true, plan} or a refusal naming the scene.
   */
  static applyEdits(current, scenes, palette, subtitles) {
    if (!Array.isArray(scenes) || scenes.length < 1 || scenes.length > 10) {
      return { ok: false, reason: "scenes must list 1 to 10 replacement scenes.", field: "scenes" };
    }
    const plan = structuredClone(current);
    const done = new Set();
    for (const [i, scene] of scenes.entries()) {
      const field = `scenes[${i}].id`;
      if (!SiteActions.isObject(scene) || typeof scene.id !== "string") {
        return { ok: false, reason: "Each replacement scene needs an id.", field };
      }
      const index = plan.scenes.findIndex((s) => s.id === scene.id);
      if (index < 0) {
        const ids = plan.scenes.map((s) => s.id).join(", ");
        return { ok: false, reason: `There is no scene "${scene.id}" in the current plan. Its scenes are: ${ids}. Nothing changed.`, field };
      }
      if (done.has(scene.id)) return { ok: false, reason: `The scene "${scene.id}" is replaced twice.`, field };
      done.add(scene.id);
      plan.scenes[index] = scene;
    }
    if (palette !== undefined) plan.palette = palette;
    if (subtitles !== undefined) plan.subtitles = subtitles;
    return { ok: true, plan };
  }

  /** :return: A refusal when the Project's step does not allow a new version, else null. */
  static stepProblem() {
    const step = store.nextStep();
    if (ProjectStore.STORE_STEPS.includes(step)) return null;
    return { ok: false, reason: ProjectStore.cannotStore(step), field: "step", next_step: step };
  }

  /** Store a checked plan as a new version. */
  static store(plan, summary, what = "Plan") {
    const r = store.addVersion(plan, summary, "writer");
    if (!r.ok) return SiteActions.refused("writer", what, r);
    return { ok: true, version: r.version, round: r.round, scenes: plan.scenes.length, next_step: store.nextStep() };
  }

  static reviewVideo() {
    const p = store.get();
    if (!p) return SiteActions.noProject();
    const v = store.currentVersion();
    if (!v) return { ok: false, reason: "There is no version to review yet.", field: "version", next_step: store.nextStep() };
    const existing = store.currentReview();
    if (existing) {
      // The same version gives the same Measurements.
      return { ok: true, already_reviewed: true, ...SiteActions.reviewSummary(v.n, existing), next_step: store.nextStep() };
    }
    const measurements = Measure.measure(v.plan, p.transcript, p.format, { seconds: p.audio.seconds });
    const stored = store.setReview(Measure.review(measurements), "studio");
    if (!stored.ok) return SiteActions.refused("studio", "Review", stored);
    return { ok: true, ...SiteActions.reviewSummary(v.n, store.currentReview()), next_step: store.nextStep() };
  }

  static saveComplaints({ complaints }) {
    if (!store.get()) return SiteActions.noProject();
    const r = store.setComplaints(complaints, "customer");
    if (!r.ok) return SiteActions.refused("customer", "Complaints", r);
    return { ok: true, saved: r.saved, next_step: store.nextStep() };
  }
}

// The runtime calls the module's registerActions export.
export const registerActions = SiteActions.registerActions;
