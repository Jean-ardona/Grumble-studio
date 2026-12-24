// Layout: turns one scene of a valid Scene plan into boxes (rectangle, font size, wrapped
// lines) for a frame size. The Renderer draws these boxes and the Measurements check them,
// so both see the same layout. No DOM and no canvas: text width comes from a function the
// caller passes. See design.md "Layout and Renderer".

export class Layout {
  static FRAMES = { vertical: { w: 1080, h: 1920 }, horizontal: { w: 1920, h: 1080 } };
  /** Size steps as a share of the frame height. */
  static SIZE_SHARE = { s: 0.025, m: 0.035, l: 0.05, xl: 0.07 };
  static SIZE_ORDER = ["s", "m", "l", "xl"];
  static DEFAULT_SIZE = { text: "l", keyword: "xl", list: "m", number: "xl", icon: "l", shape: "m" };
  static LINE_HEIGHT = 1.2;

  /**
   * :param format: "vertical" or "horizontal".
   * :return: {format, w, h} in frame pixels.
   */
  static frame(format) {
    const f = Layout.FRAMES[format] || Layout.FRAMES.vertical;
    return { format: Layout.FRAMES[format] ? format : "vertical", w: f.w, h: f.h };
  }

  /**
   * The area free for elements. Vertical keeps 6 % at the sides, 10 % at the top and 22 %
   * at the bottom for the subtitles; horizontal keeps 6 % all round.
   *
   * :return: {x, y, w, h}.
   */
  static safeArea(frame) {
    const side = frame.w * 0.06;
    const top = frame.format === "vertical" ? frame.h * 0.1 : frame.h * 0.06;
    const bottom = frame.format === "vertical" ? frame.h * 0.22 : frame.h * 0.06;
    return { x: side, y: top, w: frame.w - 2 * side, h: frame.h - top - bottom };
  }

  /** :return: The rectangle of one slot inside the safe area. */
  static slotRect(slot, frame) {
    const s = Layout.safeArea(frame);
    const band = { y: s.y + s.h * 0.25, h: s.h * 0.5 };
    switch (slot) {
      case "top": return { x: s.x, y: s.y, w: s.w, h: s.h * 0.25 };
      case "bottom": return { x: s.x, y: s.y + s.h * 0.75, w: s.w, h: s.h * 0.25 };
      case "left": return { x: s.x, y: band.y, w: s.w / 2, h: band.h };
      case "right": return { x: s.x + s.w / 2, y: band.y, w: s.w / 2, h: band.h };
      default: return { x: s.x, y: band.y, w: s.w, h: band.h };
    }
  }

  /**
   * Width of a text when the real font is not at hand, in frame pixels. A fair average for
   * Plus Jakarta Sans; the Renderer passes a canvas-based function instead.
   */
  static approxMeasure(text, px) {
    return text.length * px * 0.58;
  }

  /**
   * When each scene starts: the first at 0, the others at their first word's start. A
   * scene lasts until the next one starts, the last until the audio ends.
   *
   * :return: A list of start times in seconds, one per scene.
   */
  static sceneStarts(plan, transcript) {
    return plan.scenes.map((s, k) => (k === 0 ? 0 : transcript.words[s.from].start));
  }

  /** :return: The index of the scene showing at time t. */
  static sceneIndexAt(plan, transcript, t) {
    const starts = Layout.sceneStarts(plan, transcript);
    let index = 0;
    for (let k = 0; k < starts.length; k += 1) if (t >= starts[k]) index = k;
    return index;
  }

  /** :return: The time an element enters: the start of word `at`, else its scene's start. */
  static elementStart(plan, transcript, sceneIndex, element) {
    if (Number.isInteger(element.at)) return transcript.words[element.at].start;
    return Layout.sceneStarts(plan, transcript)[sceneIndex];
  }

  /**
   * Boxes for one scene.
   *
   * :param plan: A valid Scene plan.
   * :param transcript: {words: [{i, text, start, end}]}.
   * :param sceneIndex: Which scene.
   * :param frame: From `Layout.frame`.
   * :param measure: (text, px, weight) => width in frame pixels.
   * :return: {sceneIndex, elements: [{index, kind, slot, rect, fontSize, lines, overflow, ...}],
   *   subtitle: {rect, fontSize, pages, overflow}}. `overflow` is true when the box does not
   *   fit its slot after one size step down, or sticks out of the frame.
   */
  static layout(plan, transcript, sceneIndex, frame, measure = Layout.approxMeasure) {
    const scene = plan.scenes[sceneIndex];
    return {
      sceneIndex,
      elements: scene.elements.map((e, index) => Layout.element(e, index, frame, measure)),
      subtitle: Layout.subtitle(plan, transcript, scene, frame, measure),
    };
  }

  /** One element: pick its size step, shrinking one step at most, and place it in its slot. */
  static element(e, index, frame, measure) {
    const slot = Layout.slotRect(e.slot, frame);
    const size = e.size || Layout.DEFAULT_SIZE[e.kind];
    let box = Layout.place(e, slot, size, frame, measure);
    let used = size;
    const step = Layout.SIZE_ORDER.indexOf(size);
    if (!box.fits && step > 0) {
      used = Layout.SIZE_ORDER[step - 1];
      box = Layout.place(e, slot, used, frame, measure); // One step down; if it still does not fit, it overflows.
    }
    return { index, kind: e.kind, slot: e.slot, size: used, ...box, overflow: !box.fits || !inside(box.rect, frame) };
  }

  /** Lay one element out at one size step, centered in its slot. */
  static place(e, slot, size, frame, measure) {
    const unit = Layout.SIZE_SHARE[size] * frame.h;
    switch (e.kind) {
      case "icon": {
        const side = Math.min(unit * 2.4, slot.w, slot.h);
        return centered(slot, side, side, { fontSize: unit });
      }
      case "shape": {
        const side = Math.min(unit * 3, slot.w, slot.h);
        if (e.shape === "bar") return centered(slot, Math.min(slot.w, side * 3), unit * 0.5, { fontSize: unit });
        return centered(slot, side, side, { fontSize: unit });
      }
      case "list": return Layout.placeList(e, slot, unit, measure);
      case "number": return Layout.placeNumber(e, slot, unit, measure);
      default: return Layout.placeText(e.text, slot, unit, measure, e.kind === "keyword" ? 800 : 700);
    }
  }

  /** Wrap a text to a width. :return: Lines with their widths, and whether a word is too wide. */
  static wrap(text, px, maxWidth, measure, weight) {
    const lines = [];
    let current = "";
    let wide = false;
    for (const word of text.split(/\s+/).filter(Boolean)) {
      if (measure(word, px, weight) > maxWidth) wide = true;
      const tryLine = current ? `${current} ${word}` : word;
      if (current && measure(tryLine, px, weight) > maxWidth) {
        lines.push(current);
        current = word;
      } else {
        current = tryLine;
      }
    }
    if (current) lines.push(current);
    return { lines: lines.map((t) => ({ text: t, w: measure(t, px, weight) })), wide };
  }

  static placeText(text, slot, px, measure, weight) {
    const { lines, wide } = Layout.wrap(text, px, slot.w, measure, weight);
    const lh = px * Layout.LINE_HEIGHT;
    const w = Math.max(...lines.map((l) => l.w), 0);
    const h = lines.length * lh;
    const box = centered(slot, w, h, { fontSize: px, weight, lineHeight: lh, lines });
    return { ...box, fits: !wide && h <= slot.h + 0.5 };
  }

  static placeList(e, slot, px, measure) {
    const indent = px * 1.3;
    const lh = px * Layout.LINE_HEIGHT;
    const gap = px * 0.45;
    let y = 0;
    let wide = false;
    let w = 0;
    const items = e.items.map((text) => {
      const r = Layout.wrap(text, px, slot.w - indent, measure, 700);
      wide = wide || r.wide;
      const h = r.lines.length * lh;
      const item = { text, lines: r.lines, y, h };
      y += h + gap;
      w = Math.max(w, indent + Math.max(...r.lines.map((l) => l.w), 0));
      return item;
    });
    const h = y - gap;
    const box = centered(slot, w, h, { fontSize: px, weight: 700, lineHeight: lh, indent, items });
    return { ...box, fits: !wide && h <= slot.h + 0.5 };
  }

  static placeNumber(e, slot, px, measure) {
    const fontSize = px * 1.4;
    const text = Layout.formatNumber(e.value);
    const lh = fontSize * Layout.LINE_HEIGHT;
    const labelPx = fontSize * 0.4;
    const label = e.label ? Layout.wrap(e.label, labelPx, slot.w, measure, 600) : { lines: [], wide: false };
    const w = Math.max(measure(text, fontSize, 800), ...label.lines.map((l) => l.w));
    const h = lh + label.lines.length * labelPx * Layout.LINE_HEIGHT;
    const box = centered(slot, w, h, { fontSize, weight: 800, lineHeight: lh, lines: [{ text, w: measure(text, fontSize, 800) }], label: label.lines, labelSize: labelPx });
    return { ...box, fits: !label.wide && w <= slot.w + 0.5 && h <= slot.h + 0.5 };
  }

  /** :return: A number as text with thousands separators, such as 12,500. */
  static formatNumber(value) {
    return Number.isInteger(value) ? value.toLocaleString("en-US") : String(value);
  }

  /**
   * The subtitle block of one scene: its words, grouped into pages of up to two lines.
   * Style `pop` shows one word at a time, so its pages are single words.
   */
  static subtitle(plan, transcript, scene, frame, measure) {
    const { style, position, size } = plan.subtitles;
    const px = Layout.SIZE_SHARE[size] * frame.h;
    const lh = px * Layout.LINE_HEIGHT;
    const maxW = frame.w * 0.88;
    const rows = style === "pop" ? 1 : 2;
    const blockH = rows * lh;
    // Vertical: subtitles sit above the bottom 14 %, which the apps cover with their own text.
    const marginTop = frame.format === "vertical" ? frame.h * 0.1 : frame.h * 0.06;
    const marginBottom = frame.format === "vertical" ? frame.h * 0.15 : frame.h * 0.06;
    const y = position === "top" ? marginTop : position === "middle" ? (frame.h - blockH) / 2 : frame.h - marginBottom - blockH;
    const rect = { x: (frame.w - maxW) / 2, y, w: maxW, h: blockH };
    const words = transcript.words.slice(scene.from, scene.to + 1);
    const space = measure(" ", px, 800);
    let overflow = false;
    const pages = [];
    let page = null;
    let line = null;
    const newPage = () => { page = { from: -1, to: -1, lines: [] }; pages.push(page); };
    const newLine = () => { line = { from: -1, to: -1, words: [], w: 0 }; page.lines.push(line); };
    for (const word of words) {
      const w = measure(word.text, px, 800);
      if (w > maxW) overflow = true;
      if (style === "pop") {
        newPage();
        newLine();
      } else {
        if (!page) { newPage(); newLine(); }
        if (line.words.length && line.w + space + w > maxW) {
          if (page.lines.length >= rows) newPage();
          newLine();
        }
      }
      line.words.push({ i: word.i, text: word.text, x: line.words.length ? line.w + space : 0, w });
      line.w = line.words.length > 1 ? line.w + space + w : w;
      if (line.from < 0) line.from = word.i;
      line.to = word.i;
      if (page.from < 0) page.from = word.i;
      page.to = word.i;
    }
    for (const p of pages) p.lines.forEach((l, n) => { l.y = y + n * lh; l.x = (frame.w - l.w) / 2; });
    return { rect, fontSize: px, lineHeight: lh, rows, pages, overflow: overflow || !inside(rect, frame) };
  }

  /**
   * :return: The page of a scene's subtitles that holds word `i`, or null.
   */
  static pageOf(subtitle, i) {
    return subtitle.pages.find((p) => i >= p.from && i <= p.to) || null;
  }
}

/** A rectangle w x h centered in a slot, with extra fields. */
function centered(slot, w, h, extra) {
  return { rect: { x: slot.x + (slot.w - w) / 2, y: slot.y + (slot.h - h) / 2, w, h }, fits: true, ...extra };
}

function inside(r, frame) {
  return r.x >= -0.5 && r.y >= -0.5 && r.x + r.w <= frame.w + 0.5 && r.y + r.h <= frame.h + 0.5;
}
