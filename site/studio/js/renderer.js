// Renderer: draws one frame of the video at time t on a 2D canvas, from a Scene plan and
// the transcript. `drawFrame` is a pure function of its inputs: every animation comes from
// `t` and the word times, never from the clock or Math.random, so the same plan gives the
// same frames. Only fonts, icons and shapes served by the site are used. See design.md
// "Layout and Renderer".

import { Layout } from "./layout.js";
import { ICONS } from "./icons.js";

export class Renderer {
  /** The five colour sets: a background pair, an ink, an accent and a soft colour. */
  static PALETTES = {
    grape: { bg1: "#1B1030", bg2: "#5B21B6", ink: "#F5F3FF", accent: "#C6F432", soft: "#C4B5FD" },
    sunset: { bg1: "#3B0F2E", bg2: "#9A3412", ink: "#FFF7ED", accent: "#FDE047", soft: "#FDBA74" },
    ocean: { bg1: "#04213B", bg2: "#0E7490", ink: "#F0FAFF", accent: "#5EEAD4", soft: "#93C5FD" },
    lime: { bg1: "#10260F", bg2: "#3F7D20", ink: "#F7FFE8", accent: "#C6F432", soft: "#A3D977" },
    mono: { bg1: "#0A0A0B", bg2: "#2C2C32", ink: "#FAFAFA", accent: "#E4E4E7", soft: "#A1A1AA" },
  };
  static FONT = "Jakarta, system-ui, sans-serif";
  static ENTER_SECONDS = 0.35;
  static COUNT_SECONDS = 0.8;
  /** A subtitle page fades out when this long passes after its last spoken word. */
  static SUBTITLE_HOLD = 0.8;

  /**
   * Load the site's fonts, so the first frame uses them. Call before the first draw.
   *
   * :return: A Promise that resolves when the fonts are ready, or at once without a document.
   */
  static async ready() {
    if (typeof document === "undefined" || !document.fonts) return;
    await Promise.all([800, 700, 600].map((w) => document.fonts.load(`${w} 40px Jakarta`, "Abc")));
  }

  /** :return: A (text, px, weight) => width function that measures with the canvas context. */
  static measurer(ctx) {
    return (text, px, weight = 700) => {
      ctx.font = `${weight} ${px}px ${Renderer.FONT}`;
      return ctx.measureText(text).width;
    };
  }

  /**
   * The word being spoken at time t: the last word of the plan's transcript that started.
   *
   * :return: The word index, or -1 before the first word.
   */
  static currentWord(transcript, t) {
    let index = -1;
    for (const w of transcript.words) {
      if (w.start <= t) index = w.i; else break;
    }
    return index;
  }

  /**
   * Draw one frame. The canvas can be any size with the frame's proportions: the drawing
   * is scaled from frame pixels to the canvas width.
   *
   * :param ctx: A CanvasRenderingContext2D.
   * :param plan: A valid Scene plan.
   * :param transcript: {words: [{i, text, start, end}]}.
   * :param t: Time in seconds.
   * :param frame: From `Layout.frame`.
   */
  static drawFrame(ctx, plan, transcript, t, frame) {
    const palette = Renderer.PALETTES[plan.palette];
    const k = Layout.sceneIndexAt(plan, transcript, t);
    const scene = plan.scenes[k];
    const boxes = Layout.layout(plan, transcript, k, frame, Renderer.measurer(ctx));
    ctx.save();
    const scale = ctx.canvas.width / frame.w;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    Renderer.background(ctx, scene.background || "gradient", palette, t, frame);
    for (const box of boxes.elements) {
      const element = scene.elements[box.index];
      const start = Layout.elementStart(plan, transcript, k, element);
      Renderer.element(ctx, element, box, palette, t, start, transcript, frame);
    }
    if (plan.subtitles.style !== "off") Renderer.subtitles(ctx, plan.subtitles.style, boxes.subtitle, palette, transcript, t, frame);
    ctx.restore();
  }

  // Background

  static background(ctx, kind, palette, t, frame) {
    ctx.globalAlpha = 1;
    if (kind === "solid") {
      ctx.fillStyle = palette.bg1;
      ctx.fillRect(0, 0, frame.w, frame.h);
      return;
    }
    const g = ctx.createLinearGradient(0, 0, frame.w, frame.h);
    g.addColorStop(0, palette.bg1);
    g.addColorStop(1, palette.bg2);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, frame.w, frame.h);
    if (kind !== "blobs") return;
    // Two soft blobs on fixed paths of t.
    const r = Math.max(frame.w, frame.h) * 0.35;
    const blobs = [
      { x: 0.25 + 0.08 * Math.sin(t * 0.5), y: 0.25 + 0.06 * Math.cos(t * 0.4), color: palette.accent, a: 0.22 },
      { x: 0.75 + 0.08 * Math.cos(t * 0.45), y: 0.75 + 0.06 * Math.sin(t * 0.35), color: palette.soft, a: 0.3 },
    ];
    for (const b of blobs) {
      const cx = b.x * frame.w;
      const cy = b.y * frame.h;
      const rg = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
      rg.addColorStop(0, withAlpha(b.color, b.a));
      rg.addColorStop(1, withAlpha(b.color, 0));
      ctx.fillStyle = rg;
      ctx.fillRect(0, 0, frame.w, frame.h);
    }
  }

  // Elements

  /** Entrance progress, 0 to 1, from the time the element enters. */
  static progress(t, start, seconds = Renderer.ENTER_SECONDS) {
    return Math.min(1, Math.max(0, (t - start) / seconds));
  }

  static element(ctx, e, box, palette, t, start, transcript, frame) {
    const enter = e.enter || "fade";
    const p = Renderer.progress(t, start);
    if (e.kind === "list") return Renderer.list(ctx, e, box, palette, t, start, transcript, frame, enter);
    if (t < start) return;
    const color = palette[colorOf(e)];
    const alpha = enter === "none" ? 1 : enter === "type" ? 1 : p;
    const cx = box.rect.x + box.rect.w / 2;
    const cy = box.rect.y + box.rect.h / 2;
    ctx.save();
    ctx.globalAlpha = alpha;
    if (enter === "pop") {
      const s = 0.7 + 0.3 * easeOutBack(p);
      ctx.translate(cx, cy);
      ctx.scale(s, s);
      ctx.translate(-cx, -cy);
    } else if (enter === "slide") {
      ctx.translate(0, (1 - easeOut(p)) * frame.h * 0.05);
    }
    ctx.fillStyle = color;
    ctx.strokeStyle = color;
    switch (e.kind) {
      case "icon": Renderer.icon(ctx, e.icon, box.rect); break;
      case "shape": Renderer.shape(ctx, e.shape, box.rect); break;
      case "number": Renderer.number(ctx, e, box, palette, t, start); break;
      default: Renderer.lines(ctx, box, enter === "type" ? p : 1); break;
    }
    ctx.restore();
  }

  /** Centered lines of a text box. `shown` is the share of letters to draw (typing). */
  static lines(ctx, box, shown = 1) {
    ctx.font = `${box.weight} ${box.fontSize}px ${Renderer.FONT}`;
    ctx.textAlign = "center";
    let left = Math.ceil(box.lines.reduce((n, l) => n + l.text.length, 0) * shown);
    box.lines.forEach((line, n) => {
      if (left <= 0) return;
      const text = line.text.slice(0, left);
      left -= line.text.length;
      ctx.fillText(text, box.rect.x + box.rect.w / 2, box.rect.y + (n + 0.5) * box.lineHeight);
    });
  }

  static number(ctx, e, box, palette, t, start) {
    const shown = e.value * easeOut(Renderer.progress(t, start, Renderer.COUNT_SECONDS));
    const value = Number.isInteger(e.value) ? Math.round(shown) : Number(shown.toFixed(String(e.value).split(".")[1]?.length ?? 0));
    const cx = box.rect.x + box.rect.w / 2;
    ctx.textAlign = "center";
    ctx.font = `800 ${box.fontSize}px ${Renderer.FONT}`;
    ctx.fillText(Layout.formatNumber(value), cx, box.rect.y + box.lineHeight / 2);
    if (box.label.length) {
      ctx.font = `600 ${box.labelSize}px ${Renderer.FONT}`;
      ctx.fillStyle = palette.soft;
      box.label.forEach((line, n) => {
        ctx.fillText(line.text, cx, box.rect.y + box.lineHeight + (n + 0.5) * box.labelSize * Layout.LINE_HEIGHT);
      });
    }
  }

  static list(ctx, e, box, palette, t, start, transcript, frame, enter) {
    const color = palette[colorOf(e)];
    ctx.font = `${box.weight} ${box.fontSize}px ${Renderer.FONT}`;
    ctx.textAlign = "left";
    box.items.forEach((item, n) => {
      const at = e.reveal ? transcript.words[e.reveal[n]].start : start + n * 0.15;
      const p = Renderer.progress(t, at);
      if (t < at) return;
      ctx.save();
      ctx.globalAlpha = enter === "none" ? 1 : p;
      if (enter === "slide") ctx.translate((1 - easeOut(p)) * -frame.w * 0.05, 0);
      ctx.fillStyle = palette.accent;
      ctx.beginPath();
      ctx.arc(box.rect.x + box.indent * 0.3, box.rect.y + item.y + box.lineHeight / 2, box.fontSize * 0.14, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = color;
      item.lines.forEach((line, i) => {
        ctx.fillText(line.text, box.rect.x + box.indent, box.rect.y + item.y + (i + 0.5) * box.lineHeight);
      });
      ctx.restore();
    });
  }

  /** An outline icon from icons.js, drawn in a 24 x 24 grid scaled to the box. */
  static icon(ctx, name, rect) {
    const s = rect.w / 24;
    ctx.translate(rect.x, rect.y);
    ctx.scale(s, s);
    ctx.lineWidth = 2;
    ctx.stroke(new Path2D(ICONS[name]));
  }

  static shape(ctx, shape, r) {
    const cx = r.x + r.w / 2;
    const cy = r.y + r.h / 2;
    ctx.beginPath();
    if (shape === "circle") {
      ctx.arc(cx, cy, r.w / 2, 0, Math.PI * 2);
      ctx.fill();
    } else if (shape === "ring") {
      ctx.lineWidth = r.w * 0.08;
      ctx.arc(cx, cy, r.w / 2 - r.w * 0.04, 0, Math.PI * 2);
      ctx.stroke();
    } else if (shape === "bar") {
      const rad = r.h / 2;
      ctx.moveTo(r.x + rad, r.y);
      ctx.arcTo(r.x + r.w, r.y, r.x + r.w, r.y + r.h, rad);
      ctx.arcTo(r.x + r.w, r.y + r.h, r.x, r.y + r.h, rad);
      ctx.arcTo(r.x, r.y + r.h, r.x, r.y, rad);
      ctx.arcTo(r.x, r.y, r.x + r.w, r.y, rad);
      ctx.fill();
    } else {
      const a = r.w / 2;
      ctx.moveTo(cx - a, cy);
      ctx.bezierCurveTo(cx - a, cy - a * 1.1, cx + a * 0.2, cy - a * 1.2, cx + a, cy - a * 0.2);
      ctx.bezierCurveTo(cx + a * 1.1, cy + a * 0.9, cx - a * 0.3, cy + a * 1.1, cx - a, cy);
      ctx.fill();
    }
  }

  // Subtitles

  /**
   * The subtitle page showing at time t: the page of the word being spoken, until
   * SUBTITLE_HOLD seconds after it ends.
   *
   * :return: The page, or null when no subtitle shows.
   */
  static subtitlePage(sub, transcript, t) {
    const i = Renderer.currentWord(transcript, t);
    if (i < 0) return null;
    const page = Layout.pageOf(sub, i);
    if (!page) return null;
    if (t > transcript.words[i].end + Renderer.SUBTITLE_HOLD) return null;
    return page;
  }

  static subtitles(ctx, style, sub, palette, transcript, t, frame) {
    const page = Renderer.subtitlePage(sub, transcript, t);
    if (!page) return;
    const i = Renderer.currentWord(transcript, t);
    const word = transcript.words[i];
    ctx.font = `800 ${sub.fontSize}px ${Renderer.FONT}`;
    ctx.textAlign = "left";
    ctx.lineWidth = sub.fontSize * 0.2;
    ctx.strokeStyle = "rgba(0, 0, 0, 0.55)";
    const pop = style === "pop" ? 0.9 + 0.1 * easeOutBack(Renderer.progress(t, word.start, 0.12)) : 1;
    for (const line of page.lines) {
      const cy = line.y + sub.lineHeight / 2;
      ctx.save();
      if (pop !== 1) {
        ctx.translate(frame.w / 2, cy);
        ctx.scale(pop, pop);
        ctx.translate(-frame.w / 2, -cy);
      }
      for (const w of line.words) {
        const x = line.x + w.x;
        ctx.strokeText(w.text, x, cy);
        ctx.fillStyle = style === "karaoke" && w.i === i ? palette.accent : palette.ink;
        ctx.fillText(w.text, x, cy);
      }
      ctx.restore();
    }
  }
}

// Helpers

/** The name of the palette color an element draws in. */
export function colorOf(e) {
  if (e.color) return e.color;
  return { keyword: "accent", number: "accent", icon: "accent", shape: "soft" }[e.kind] || "ink";
}

function easeOut(p) {
  return 1 - (1 - p) ** 3;
}

function easeOutBack(p) {
  const c = 1.70158;
  return 1 + (c + 1) * (p - 1) ** 3 + c * (p - 1) ** 2;
}

/** "#RRGGBB" as an rgba() string. */
function withAlpha(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}
