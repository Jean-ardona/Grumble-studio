// The Scene vocabulary: what a Scene plan may say, checked in code. The Writer sends data;
// nothing it writes runs. See design.md "Scene vocabulary". No DOM: pure functions.
//
// A plan that passes `validate` stays inside the frame by construction: elements only name
// slots, and the layout puts the slots inside the safe area (js/layout.js).

import { ICON_NAMES } from "./icons.js";

export class SceneVocabulary {
  static PALETTES = ["grape", "sunset", "ocean", "lime", "mono"];
  static STYLES = ["karaoke", "pop", "line", "off"];
  static POSITIONS = ["top", "middle", "bottom"];
  static SIZES = ["s", "m", "l", "xl"];
  static LAYOUTS = ["title", "keyword", "list", "number", "quote", "plain"];
  static BACKGROUNDS = ["solid", "gradient", "blobs"];
  static KINDS = ["text", "keyword", "list", "number", "icon", "shape"];
  static SLOTS = ["top", "center", "bottom", "left", "right"];
  static ENTERS = ["none", "fade", "pop", "slide", "type"];
  static COLORS = ["ink", "accent", "soft"];
  static SHAPES = ["circle", "ring", "bar", "blob"];
  static ICONS = ICON_NAMES;

  static SCENES_MIN = 1;
  static SCENES_MAX = 40;
  static ELEMENTS_MAX = 4;
  static TEXT_MAX = 60;
  static ITEM_MAX = 40;
  static LABEL_MAX = 40;
  static ITEMS_MIN = 2;
  static ITEMS_MAX = 5;
  static PLAN_MAX_BYTES = 32 * 1024;
  static ID = /^[a-z][a-z0-9_]{0,19}$/;

  /**
   * Fields of an element beyond `kind` and `slot`: which are required and which optional.
   * Any other field is refused.
   */
  static FIELDS = {
    text: { required: ["text"], optional: ["size", "enter", "at", "color"] },
    keyword: { required: ["text"], optional: ["size", "enter", "at"] },
    list: { required: ["items"], optional: ["size", "enter", "reveal", "color"] },
    number: { required: ["value"], optional: ["label", "size", "enter", "at", "color"] },
    icon: { required: ["icon"], optional: ["size", "enter", "at", "color"] },
    shape: { required: ["shape"], optional: ["size", "enter", "at", "color"] },
  };

  /**
   * Check a Scene plan against the vocabulary and the transcript.
   *
   * :param plan: The Scene plan, as parsed JSON.
   * :param transcript: {words: [...]} with at least the word count that matters.
   * :return: {ok: true, plan} with a copy of the plan, or {ok: false, reason, field} for
   *   the first problem, where field is its path, such as "scenes[3].elements[0].at".
   */
  static validate(plan, transcript) {
    const words = transcript?.words?.length;
    if (!Number.isInteger(words) || words < 1) return bad("plan", "There is no transcript to plan against.");
    if (!isObject(plan)) return bad("plan", "The plan must be an object.");
    let size;
    try {
      size = JSON.stringify(plan).length;
    } catch {
      return bad("plan", "The plan must be plain JSON data.");
    }
    if (size > SceneVocabulary.PLAN_MAX_BYTES) {
      return bad("plan", `The plan is ${(size / 1024).toFixed(1)} KB; the limit is ${SceneVocabulary.PLAN_MAX_BYTES / 1024} KB.`);
    }
    const V = SceneVocabulary;
    return first(
      () => exactKeys(plan, "", ["palette", "subtitles", "scenes"], []),
      () => oneOf(plan.palette, V.PALETTES, "palette"),
      () => V.checkSubtitles(plan.subtitles),
      () => V.checkScenes(plan.scenes, words),
    ) ?? { ok: true, plan: structuredClone(plan) };
  }

  static checkSubtitles(s) {
    const V = SceneVocabulary;
    if (!isObject(s)) return bad("subtitles", "subtitles must be an object with style, position and size.");
    return first(
      () => exactKeys(s, "subtitles", ["style", "position", "size"], []),
      () => oneOf(s.style, V.STYLES, "subtitles.style"),
      () => oneOf(s.position, V.POSITIONS, "subtitles.position"),
      () => oneOf(s.size, V.SIZES, "subtitles.size"),
    );
  }

  static checkScenes(scenes, words) {
    const V = SceneVocabulary;
    if (!Array.isArray(scenes)) return bad("scenes", "scenes must be a list.");
    if (scenes.length < V.SCENES_MIN || scenes.length > V.SCENES_MAX) {
      return bad("scenes", `A plan has ${V.SCENES_MIN} to ${V.SCENES_MAX} scenes; this one has ${scenes.length}.`);
    }
    const ids = new Set();
    let covered = -1; // The last word index the earlier scenes cover.
    for (let k = 0; k < scenes.length; k += 1) {
      const path = `scenes[${k}]`;
      const s = scenes[k];
      if (!isObject(s)) return bad(path, "A scene must be an object.");
      const problem = first(
        () => exactKeys(s, path, ["id", "from", "to", "layout", "elements"], ["background"]),
        () => (typeof s.id === "string" && V.ID.test(s.id) ? null
          : bad(`${path}.id`, "id must be lower-case letters, digits and _, starting with a letter, up to 20 characters.")),
        () => (ids.has(s.id) ? bad(`${path}.id`, `The id "${s.id}" is used twice.`) : null),
        () => V.checkSpan(s, path, words, covered, k === scenes.length - 1),
        () => oneOf(s.layout, V.LAYOUTS, `${path}.layout`),
        () => (s.background === undefined ? null : oneOf(s.background, V.BACKGROUNDS, `${path}.background`)),
        () => V.checkElements(s, path),
      );
      if (problem) return problem;
      ids.add(s.id);
      covered = s.to;
    }
    return null;
  }

  /** Word spans: in order, no overlap, no gap, from word 0 to the last word. */
  static checkSpan(s, path, words, covered, isLast) {
    for (const key of ["from", "to"]) {
      if (!Number.isInteger(s[key])) return bad(`${path}.${key}`, `${key} must be a whole word number.`);
      if (s[key] < 0 || s[key] >= words) {
        return bad(`${path}.${key}`, `${key} is ${s[key]}, but the transcript has words 0 to ${words - 1}.`);
      }
    }
    if (s.to < s.from) return bad(`${path}.to`, `to (${s.to}) comes before from (${s.from}).`);
    if (s.from <= covered) {
      return bad(`${path}.from`, `from (${s.from}) overlaps or comes before the previous scene, which ends at word ${covered}.`);
    }
    if (s.from > covered + 1) {
      return bad(`${path}.from`, `Words ${covered + 1} to ${s.from - 1} are in no scene. This scene must start at word ${covered + 1}.`);
    }
    if (isLast && s.to !== words - 1) {
      return bad(`${path}.to`, `The last scene ends at word ${s.to}, but the transcript ends at word ${words - 1}. Every word must be in a scene.`);
    }
    return null;
  }

  static checkElements(scene, path) {
    const V = SceneVocabulary;
    if (!Array.isArray(scene.elements)) return bad(`${path}.elements`, "elements must be a list.");
    if (scene.elements.length > V.ELEMENTS_MAX) {
      return bad(`${path}.elements`, `A scene has at most ${V.ELEMENTS_MAX} elements; this one has ${scene.elements.length}.`);
    }
    for (let j = 0; j < scene.elements.length; j += 1) {
      const problem = V.checkElement(scene.elements[j], `${path}.elements[${j}]`, scene);
      if (problem) return problem;
    }
    return null;
  }

  static checkElement(e, path, scene) {
    const V = SceneVocabulary;
    if (!isObject(e)) return bad(path, "An element must be an object.");
    const kind = oneOf(e.kind, V.KINDS, `${path}.kind`);
    if (kind) return kind;
    const fields = V.FIELDS[e.kind];
    return first(
      () => exactKeys(e, path, ["kind", "slot", ...fields.required], fields.optional),
      () => oneOf(e.slot, V.SLOTS, `${path}.slot`),
      () => V.checkContent(e, path, scene),
      () => (e.size === undefined ? null : oneOf(e.size, V.SIZES, `${path}.size`)),
      () => (e.enter === undefined ? null : oneOf(e.enter, V.ENTERS, `${path}.enter`)),
      () => (e.color === undefined ? null : oneOf(e.color, V.COLORS, `${path}.color`)),
      () => (e.at === undefined ? null : wordIn(e.at, scene, `${path}.at`)),
    );
  }

  /** The fields that carry the element's content. */
  static checkContent(e, path, scene) {
    const V = SceneVocabulary;
    switch (e.kind) {
      case "text":
      case "keyword":
        return text(e.text, V.TEXT_MAX, `${path}.text`);
      case "icon":
        return oneOf(e.icon, V.ICONS, `${path}.icon`);
      case "shape":
        return oneOf(e.shape, V.SHAPES, `${path}.shape`);
      case "number":
        return first(
          () => (typeof e.value === "number" && Number.isFinite(e.value) && Math.abs(e.value) <= 1e9 ? null
            : bad(`${path}.value`, "value must be a number between -1,000,000,000 and 1,000,000,000.")),
          () => (e.label === undefined ? null : text(e.label, V.LABEL_MAX, `${path}.label`)),
        );
      case "list": {
        if (!Array.isArray(e.items) || e.items.length < V.ITEMS_MIN || e.items.length > V.ITEMS_MAX) {
          return bad(`${path}.items`, `items must be a list of ${V.ITEMS_MIN} to ${V.ITEMS_MAX} texts.`);
        }
        for (let n = 0; n < e.items.length; n += 1) {
          const problem = text(e.items[n], V.ITEM_MAX, `${path}.items[${n}]`);
          if (problem) return problem;
        }
        return e.reveal === undefined ? null : V.checkReveal(e, path, scene);
      }
      default:
        return null;
    }
  }

  /** `reveal`: one word index per item, inside the scene, never going backwards. */
  static checkReveal(e, path, scene) {
    if (!Array.isArray(e.reveal) || e.reveal.length !== e.items.length) {
      return bad(`${path}.reveal`, `reveal must have one word number per item (${e.items.length}).`);
    }
    let last = scene.from;
    for (let n = 0; n < e.reveal.length; n += 1) {
      const problem = wordIn(e.reveal[n], scene, `${path}.reveal[${n}]`);
      if (problem) return problem;
      if (e.reveal[n] < last) return bad(`${path}.reveal[${n}]`, `reveal must not go backwards; ${e.reveal[n]} comes before ${last}.`);
      last = e.reveal[n];
    }
    return null;
  }

  /**
   * One scene as one plain line, for the chat and the page.
   *
   * :param scene: A scene of a valid plan.
   * :return: Such as `s2 · words 12–30 · list "Pick a size", "Choose a flavour"`.
   */
  static line(scene) {
    const parts = (scene.elements || []).map((e) => {
      switch (e.kind) {
        case "list": return `list ${e.items.map((i) => `"${i}"`).join(", ")}`;
        case "number": return `number ${e.value}${e.label ? ` "${e.label}"` : ""}`;
        case "icon": return `icon ${e.icon}`;
        case "shape": return `shape ${e.shape}`;
        default: return `${e.kind} "${e.text}"`;
      }
    });
    return `${scene.id} · words ${scene.from}–${scene.to} · ${parts.length ? parts.join(" + ") : "subtitles only"}`;
  }
}

// Helpers

function bad(field, reason) {
  return { ok: false, reason, field };
}

function isObject(x) {
  return !!x && typeof x === "object" && !Array.isArray(x);
}

/** :return: The first refusal the checks give, or null when all pass. */
function first(...checks) {
  for (const check of checks) {
    const problem = check();
    if (problem) return problem;
  }
  return null;
}

/** Refuse a missing required field, or a field that is not allowed. */
function exactKeys(obj, path, required, optional) {
  const at = (key) => (path ? `${path}.${key}` : key);
  for (const key of required) {
    if (obj[key] === undefined) return bad(at(key), `${at(key)} is missing.`);
  }
  for (const key of Object.keys(obj)) {
    if (!required.includes(key) && !optional.includes(key)) return bad(at(key), `${at(key)} is not a field of this part of the plan.`);
  }
  return null;
}

function oneOf(value, allowed, path) {
  return allowed.includes(value) ? null : bad(path, `${path} is ${JSON.stringify(value)}; it must be one of: ${allowed.join(", ")}.`);
}

function text(value, max, path) {
  if (typeof value !== "string" || !value.trim()) return bad(path, `${path} must be a text that is not empty.`);
  if (value.length > max) return bad(path, `${path} is ${value.length} characters; the limit is ${max}.`);
  return null;
}

/** A word number inside the scene. */
function wordIn(n, scene, path) {
  if (!Number.isInteger(n)) return bad(path, `${path} must be a whole word number.`);
  if (n < scene.from || n > scene.to) return bad(path, `${path} is word ${n}, outside this scene's words ${scene.from} to ${scene.to}.`);
  return null;
}
