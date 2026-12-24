// Measurements: facts about a Scene plan, computed in code from the plan, the transcript
// and the layout. The Customer words a review from these and nothing else, and code decides
// approval: a version is approved when no Measurement fails. No DOM, no canvas. See
// design.md "Measurements and review".

import { Layout } from "./layout.js";
import { Renderer, colorOf } from "./renderer.js";

export class Measure {
  static KINDS = [
    "subtitle_sync", "reading_time", "text_size", "contrast", "safe_zone",
    "overflow", "overlap", "static", "silent_text",
  ];
  /** Frames per second the plan is stepped through. */
  static FPS = 10;
  /** A subtitle word may appear this long before it is said. */
  static SYNC_EARLY = 0.3;
  /** Reading speed: seconds a text needs on screen = BASE + PER_CHAR x characters. */
  static READ_BASE = 0.6;
  static READ_PER_CHAR = 0.06;
  /** Text size as a share of the frame height. */
  static MIN_SUBTITLE_SIZE = 0.04;
  static MIN_TEXT_SIZE = 0.03;
  /** Text at least this share of the frame height counts as large for contrast. */
  static LARGE_TEXT = 0.05;
  static CONTRAST_SMALL = 4.5;
  static CONTRAST_LARGE = 3;
  /** Vertical format: the app's own interface covers these shares of the frame. */
  static ZONE_TOP = 0.1;
  static ZONE_BOTTOM = 0.22;
  static ZONE_SUBTITLE_BOTTOM = 0.14;
  static ZONE_RIGHT = 0.14;
  /** The right-hand buttons sit between these shares of the frame height. */
  static ZONE_RIGHT_FROM = 0.35;
  static ZONE_RIGHT_TO = 0.85;
  /** Seconds with nothing entering, changing or lighting up. */
  static STATIC_MAX = 4;
  /** Seconds of speech allowed with no text on screen. */
  static SILENT_MAX = 1.5;
  /** A pause shorter than this does not break a stretch of speech. */
  static SPEECH_GAP = 0.5;
  static MAX_FAILURES = 5;

  static EXPECTED = {
    subtitle_sync: "Each subtitle word appears no earlier than 0.3 s before it is said.",
    reading_time: "Each text stays on screen 0.6 s plus 0.06 s per character.",
    text_size: "Subtitles at least 4 % of the frame height, other text at least 3 %.",
    contrast: "Text contrast against its background at least 4.5:1, or 3:1 for text over 5 % of the height.",
    safe_zone: "Vertical: nothing in the top 10 %, nothing but subtitles in the bottom 22 %, no text under the app buttons on the right.",
    overflow: "Every element fits its slot and stays inside the frame.",
    overlap: "No text overlaps another element on screen.",
    static: "No stretch over 4 s where nothing enters, changes or lights up.",
    silent_text: "No stretch over 1.5 s of speech with no text on screen.",
  };

  /**
   * Measure a plan.
   *
   * :param plan: A valid Scene plan.
   * :param transcript: {words: [{i, text, start, end}]}.
   * :param format: "vertical" or "horizontal".
   * :param options.seconds: The audio length, when longer than the last word.
   * :param options.measure: A text width function; defaults to the layout's estimate.
   * :return: One Measurement per kind, in KINDS order: {id, kind, pass, time, count,
   *   failures: [{time, seen}] (the first 5), expected, seen}. `time` is the first second
   *   where it fails, or null.
   */
  static measure(plan, transcript, format, { seconds = 0, measure = Layout.approxMeasure } = {}) {
    const frame = Layout.frame(format);
    const words = transcript.words;
    const duration = Math.max(seconds, words[words.length - 1].end);
    const starts = Layout.sceneStarts(plan, transcript);
    const ends = starts.map((_, k) => (k + 1 < starts.length ? starts[k + 1] : duration));
    const found = Object.fromEntries(Measure.KINDS.map((kind) => [kind, { count: 0, failures: [] }]));
    const add = (kind, time, seen) => {
      const f = found[kind];
      f.count += 1;
      if (f.failures.length < Measure.MAX_FAILURES) f.failures.push({ time: round1(time), seen });
    };

    const scenes = plan.scenes.map((scene, k) => {
      const boxes = Layout.layout(plan, transcript, k, frame, measure);
      const parts = Measure.parts(plan, transcript, scene, k, boxes, starts[k], ends[k]);
      return { scene, k, boxes, parts, start: starts[k], end: ends[k] };
    });

    Measure.subtitleSync(plan, scenes, transcript, add);
    for (const s of scenes) {
      Measure.perScene(plan, s, frame, add);
    }
    Measure.overlapAndSilence(plan, scenes, transcript, frame, duration, add);
    Measure.staticStretches(plan, scenes, transcript, duration, add);

    return Measure.KINDS.map((kind) => {
      const f = found[kind];
      const pass = f.count === 0;
      const extra = f.count > 1 ? ` (and ${f.count - 1} more)` : "";
      return {
        id: kind, kind, pass, time: pass ? null : f.failures[0].time, count: f.count, failures: f.failures,
        expected: Measure.EXPECTED[kind], seen: pass ? "Nothing wrong." : `${f.failures[0].seen}${extra}`,
      };
    });
  }

  /**
   * Summarise Measurements as the review the Project store keeps.
   *
   * :return: {approved, failed, total, measurements}. Approved when none fails.
   */
  static review(measurements) {
    const failed = measurements.filter((m) => !m.pass).length;
    return { approved: failed === 0, failed, total: measurements.length, measurements };
  }

  /**
   * The things on screen in one scene, each with its rectangle, when it enters and what
   * it says. A list is one part per item.
   */
  static parts(plan, transcript, scene, k, boxes, sceneStart, sceneEnd) {
    const parts = [];
    for (const box of boxes.elements) {
      const e = scene.elements[box.index];
      const start = Layout.elementStart(plan, transcript, k, e);
      const base = { element: box.index, kind: e.kind, start, end: sceneEnd, overflow: box.overflow, slot: e.slot, elementRect: box.rect, first: false };
      const color = colorOf(e);
      if (e.kind === "list") {
        box.items.forEach((item, n) => {
          const at = e.reveal ? transcript.words[e.reveal[n]].start : start + n * 0.15;
          parts.push({
            ...base, first: n === 0, id: `${box.index}.${n}`, label: `"${item.text}"`, text: item.text, textLike: true, color,
            fontSize: box.fontSize, start: at,
            rect: { x: box.rect.x, y: box.rect.y + item.y, w: box.rect.w, h: item.h },
          });
        });
      } else if (e.kind === "icon" || e.kind === "shape") {
        parts.push({ ...base, first: true, id: String(box.index), label: `${e.kind} ${e.icon || e.shape}`, textLike: false, rect: box.rect });
      } else if (e.kind === "number") {
        const valueH = box.lineHeight;
        parts.push({
          ...base, first: true, id: String(box.index), label: `number ${e.value}`, text: String(e.value), textLike: false, color,
          fontSize: box.fontSize, rect: box.rect, value: true,
        });
        if (e.label) {
          parts.push({
            ...base, id: `${box.index}.label`, label: `"${e.label}"`, text: e.label, textLike: true, color: "soft",
            fontSize: box.labelSize, rect: { x: box.rect.x, y: box.rect.y + valueH, w: box.rect.w, h: box.rect.h - valueH },
          });
        }
      } else {
        parts.push({
          ...base, first: true, id: String(box.index), label: `"${e.text}"`, text: e.text, textLike: true, color,
          fontSize: box.fontSize, rect: box.rect,
        });
      }
    }
    return parts;
  }

  /** subtitle_sync: only the `line` style shows words before they are said. */
  static subtitleSync(plan, scenes, transcript, add) {
    if (plan.subtitles.style !== "line") return;
    for (const s of scenes) {
      for (const page of s.boxes.subtitle.pages) {
        const first = transcript.words[page.from].start;
        for (let i = page.from; i <= page.to; i += 1) {
          const early = transcript.words[i].start - first;
          if (early > Measure.SYNC_EARLY) {
            add("subtitle_sync", first, `At ${clock(first)} the word "${transcript.words[i].text}" shows ${early.toFixed(1)} s before it is said.`);
            break;
          }
        }
      }
    }
  }

  /** The checks that look at each scene and each part once. */
  static perScene(plan, s, frame, add) {
    const { start } = s;
    const sub = s.boxes.subtitle;
    const subtitles = plan.subtitles.style !== "off";
    const palette = Renderer.PALETTES[plan.palette];
    const background = s.scene.background || "gradient";
    const backs = background === "solid" ? [palette.bg1] : [palette.bg1, palette.bg2];

    if (subtitles) {
      if (sub.fontSize / frame.h < Measure.MIN_SUBTITLE_SIZE) {
        add("text_size", start, `At ${clock(start)} the subtitles are ${pct(sub.fontSize / frame.h)} of the frame height; the minimum is 4 %.`);
      }
      Measure.contrast("the subtitles", ["ink", ...(plan.subtitles.style === "karaoke" ? ["accent"] : [])],
        sub.fontSize, frame, palette, backs, plan.palette, start, add);
      if (sub.overflow) add("overflow", start, `At ${clock(start)} the subtitles do not fit the frame.`);
      if (frame.format === "vertical") {
        const top = sub.rect.y / frame.h;
        const bottom = (frame.h - sub.rect.y - sub.rect.h) / frame.h;
        if (top < Measure.ZONE_TOP - 1e-6) add("safe_zone", start, `At ${clock(start)} the subtitles reach the top ${pct(Measure.ZONE_TOP)} of the frame.`);
        else if (bottom < Measure.ZONE_SUBTITLE_BOTTOM - 1e-6) add("safe_zone", start, `At ${clock(start)} the subtitles reach the bottom ${pct(Measure.ZONE_SUBTITLE_BOTTOM)} of the frame.`);
      }
    }

    for (const part of s.parts) {
      const at = part.start;
      if (part.first && part.overflow) {
        add("overflow", at, `At ${clock(at)} the ${part.kind} ${part.label} does not fit its ${part.slot} slot or the frame.`);
      }
      if (part.textLike) {
        const needed = Measure.READ_BASE + Measure.READ_PER_CHAR * part.text.length;
        const shown = part.end - part.start;
        if (shown < needed) {
          add("reading_time", at, `At ${clock(at)} ${part.label} stays ${shown.toFixed(1)} s; it needs ${needed.toFixed(1)} s.`);
        }
        if (part.fontSize / frame.h < Measure.MIN_TEXT_SIZE) {
          add("text_size", at, `At ${clock(at)} ${part.label} is ${pct(part.fontSize / frame.h)} of the frame height; the minimum is 3 %.`);
        }
      }
      if (part.color && (part.textLike || part.value)) {
        Measure.contrast(part.label, [part.color], part.fontSize, frame, palette, backs, plan.palette, at, add);
      }
      if (frame.format === "vertical" && part.first) Measure.safeZone(part, frame, add);
    }
  }

  /** contrast: each color against each background color; the worst ratio decides. */
  static contrast(label, colors, fontSize, frame, palette, backs, paletteName, time, add) {
    const large = fontSize / frame.h >= Measure.LARGE_TEXT;
    const needed = large ? Measure.CONTRAST_LARGE : Measure.CONTRAST_SMALL;
    for (const name of colors) {
      const worst = Math.min(...backs.map((b) => contrastRatio(palette[name], b)));
      if (worst < needed) {
        add("contrast", time, `At ${clock(time)} ${label} in ${name} on the ${paletteName} background is ${worst.toFixed(1)}:1; it needs ${needed}:1.`);
      }
    }
  }

  /** safe_zone for one element part, in the vertical format. */
  static safeZone(part, frame, add) {
    const r = part.elementRect;
    const top = r.y / frame.h;
    const bottom = (r.y + r.h) / frame.h;
    const right = (r.x + r.w) / frame.w;
    const at = part.start;
    if (top < Measure.ZONE_TOP - 1e-6) {
      add("safe_zone", at, `At ${clock(at)} the ${part.kind} ${part.label} reaches the top ${pct(Measure.ZONE_TOP)} of the frame.`);
    } else if (bottom > 1 - Measure.ZONE_BOTTOM + 1e-6) {
      add("safe_zone", at, `At ${clock(at)} the ${part.kind} ${part.label} reaches the bottom ${pct(Measure.ZONE_BOTTOM)} of the frame.`);
    } else if (right > 1 - Measure.ZONE_RIGHT + 1e-6 && bottom > Measure.ZONE_RIGHT_FROM && top < Measure.ZONE_RIGHT_TO) {
      add("safe_zone", at, `At ${clock(at)} the ${part.kind} ${part.label} is under the app buttons on the right.`);
    }
  }

  /** Frame by frame: overlapping things, and speech with no text on screen. */
  static overlapAndSilence(plan, scenes, transcript, frame, duration, add) {
    const words = transcript.words;
    const seen = new Set();
    const subtitles = plan.subtitles.style !== "off";
    let runStart = null;
    const frames = Math.floor(duration * Measure.FPS + 1e-9);
    const closeRun = (end) => {
      if (runStart !== null && end - runStart > Measure.SILENT_MAX) {
        add("silent_text", runStart, `From ${clock(runStart)} words are spoken for ${(end - runStart).toFixed(1)} s with no text on screen.`);
      }
      runStart = null;
    };
    for (let n = 0; n <= frames; n += 1) {
      const t = n / Measure.FPS;
      const k = Layout.sceneIndexAt(plan, transcript, t);
      const s = scenes[k];
      const visible = s.parts.filter((p) => t >= p.start - 1e-9);
      const page = subtitles ? Renderer.subtitlePage(s.boxes.subtitle, transcript, t) : null;
      const things = visible.map((p) => ({ key: `${k}:${p.id}`, element: p.element, textLike: p.textLike, label: p.label, rect: p.rect }));
      if (page) {
        const x = Math.min(...page.lines.map((l) => l.x));
        const x2 = Math.max(...page.lines.map((l) => l.x + l.w));
        const sub = s.boxes.subtitle;
        things.push({
          key: `${k}:sub`, element: "sub", textLike: true, label: "the subtitles",
          rect: { x, y: page.lines[0].y, w: x2 - x, h: page.lines.length * sub.lineHeight },
        });
      }
      for (let a = 0; a < things.length; a += 1) {
        for (let b = a + 1; b < things.length; b += 1) {
          const A = things[a];
          const B = things[b];
          if (A.element === B.element || !(A.textLike || B.textLike)) continue;
          const key = `${A.key}|${B.key}`;
          if (seen.has(key) || !intersects(A.rect, B.rect)) continue;
          seen.add(key);
          add("overlap", t, `At ${clock(t)} ${A.label} overlaps ${B.label}.`);
        }
      }
      const spoken = words.some((w) => t >= w.start && t <= w.end + Measure.SPEECH_GAP);
      const shown = !!page || visible.some((p) => p.textLike);
      if (spoken && !shown) {
        if (runStart === null) runStart = t;
      } else {
        closeRun(t);
      }
    }
    closeRun(frames / Measure.FPS + 1 / Measure.FPS);
  }

  /** static: the gaps between things that enter, change or light up. */
  static staticStretches(plan, scenes, transcript, duration, add) {
    const events = [0, duration];
    for (const s of scenes) {
      events.push(s.start);
      for (const p of s.parts) {
        events.push(p.start);
        if (p.value) events.push(p.start + 0.4, p.start + Renderer.COUNT_SECONDS);
      }
      if ((s.scene.background || "gradient") === "blobs") {
        for (let t = s.start; t < s.end; t += 1) events.push(t);
      }
      const style = plan.subtitles.style;
      if (style === "karaoke" || style === "pop") {
        for (let i = s.scene.from; i <= s.scene.to; i += 1) events.push(transcript.words[i].start);
      } else if (style === "line") {
        for (const page of s.boxes.subtitle.pages) events.push(transcript.words[page.from].start);
      }
    }
    events.sort((a, b) => a - b);
    for (let i = 1; i < events.length; i += 1) {
      const gap = events[i] - events[i - 1];
      if (gap > Measure.STATIC_MAX) {
        add("static", events[i - 1], `From ${clock(events[i - 1])} nothing changes for ${gap.toFixed(1)} s.`);
      }
    }
  }
}

// Helpers

function round1(x) {
  return Math.round(x * 10) / 10;
}

function pct(x) {
  return `${Math.round(x * 1000) / 10} %`;
}

/** Seconds as m:ss. */
function clock(t) {
  const s = Math.floor(t + 1e-9);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function intersects(a, b) {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 1 && h > 1;
}

/** WCAG relative luminance of "#RRGGBB". */
function luminance(hex) {
  const n = parseInt(hex.slice(1), 16);
  const lin = (c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(n >> 16) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
}

/** WCAG contrast ratio between two "#RRGGBB" colors. */
export function contrastRatio(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
