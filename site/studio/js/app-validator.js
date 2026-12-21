// Static checks on an App before it is stored as a version. See design.md "App validator".
// The sandbox and its Content-Security-Policy block the network anyway; this module gives
// the Developer a clear reason in the same Round, and keeps the App away from the
// harness's messages. Plain text in, plain data out: Node tests and the browser share it.

/**
 * Validates the HTML of one App.
 *
 * validate() never throws. It returns {ok: true, bytes}, or {ok: false, reason, field,
 * problems}, where problems lists each rule broken (up to MAX_PROBLEMS), with its line
 * number, and reason puts them in one message the Developer can act on.
 */
export class AppValidator {
  static MAX_BYTES = 61440;
  static MAX_PROBLEMS = 5;

  /** Elements an App must not contain, anywhere in the document. */
  static TAGS = [
    ["iframe", /<iframe\b/gi, "contains <iframe>. The App is one page: build it with plain elements."],
    ["object", /<object\b/gi, "contains <object>. Draw with inline SVG or CSS instead."],
    ["embed", /<embed\b/gi, "contains <embed>. Draw with inline SVG or CSS instead."],
    ["base", /<base\b/gi, "contains <base>. Remove it; the App needs no base URL."],
    ["meta-http-equiv", /<meta\b[^>]*\bhttp-equiv\b/gi, "contains <meta http-equiv>. Remove it; the Studio sets the page policy."],
  ];

  /** Anything that loads a file from outside the App. */
  static NETWORK = [
    ["remote-url", /\b(?:src|href|action|formaction|srcset|poster|xlink:href)\s*[=:]\s*["'`]?\s*(?:https?:)?\/\/[^\s"'`>]*/gi,
      "loads {match}. The App has no network: inline everything, and use data: URLs or inline SVG for images."],
    ["remote-url", /\bsetAttribute\s*\(\s*["'`](?:src|href|action|srcset|poster)["'`]\s*,\s*["'`]\s*(?:https?:)?\/\/[^"'`]*/gi,
      "loads {match}. The App has no network: inline everything, and use data: URLs or inline SVG for images."],
    ["remote-url", /\burl\(\s*["']?\s*(?:https?:)?\/\/[^)"']*/gi,
      "loads {match} in CSS. The App has no network: use colours, gradients or data: URLs."],
    ["import", /@import\b/gi, "uses @import. Put all CSS in one <style> element."],
    ["external-script", /<script\b[^>]*\bsrc\s*=/gi, "loads a script file. Put all JavaScript inline in <script> elements."],
    ["external-link", /<link\b[^>]*\bhref\s*=\s*["']?(?!data:|#)/gi, "loads a file with <link>. Put CSS inline in <style> and leave out icons and fonts."],
  ];

  /** Browser features an App must not use. Checked in script text and inline event handlers. */
  static APIS = [
    ["fetch", /\bfetch\b/g, "uses fetch. The App has no network: keep its data in localStorage."],
    ["xhr", /\bXMLHttpRequest\b/g, "uses XMLHttpRequest. The App has no network: keep its data in localStorage."],
    ["websocket", /\bWebSocket\b/g, "uses WebSocket. The App has no network."],
    ["eventsource", /\bEventSource\b/g, "uses EventSource. The App has no network."],
    ["beacon", /\bsendBeacon\b/g, "uses sendBeacon. The App has no network."],
    ["import-scripts", /\bimportScripts\b/g, "uses importScripts. Put all JavaScript inline."],
    ["dynamic-import", /\bimport\s*\(/g, "uses import(). Put all JavaScript inline in <script> elements."],
    ["window-open", /\bwindow\s*\.\s*open\b/g, "uses window.open. The App is one page: show content in the page instead."],
    ["navigation", /\blocation\s*\.\s*(?:assign|replace)\b/g, "navigates with location.assign or location.replace. The App is one page: show content in the page instead."],
    ["navigation", /(?<![\w$])(?:(?:window|document|self)\s*\.\s*)?location(?:\s*\.\s*href)?\s*=(?!=)/g, "navigates by setting location. The App is one page: show content in the page instead."],
    ["top-parent", /(?<![\w$.])(?:(?:window|self|globalThis)\s*\.\s*)?(?:top|parent)\s*\./g, "uses top or parent. The App runs alone: use only its own window and document."],
    ["dialog", /(?<![\w$.])(?:(?:window|self|globalThis)\s*\.\s*)?(?:alert|confirm|prompt)\s*\((?![^()]*\)\s*\{)/g, "uses alert, confirm or prompt, which do nothing in the Preview. Show messages and questions in the page."],
  ];

  /** Words that belong to the harness. An App that mentions them could fake its results. */
  static HARNESS = [
    ["harness", /\bpostMessage\b/g, "mentions postMessage, which belongs to the Studio's test harness. Remove it."],
    ["harness", /\bMessageChannel\b/g, "mentions MessageChannel, which belongs to the Studio's test harness. Remove it."],
    ["harness", /\bMessagePort\b/g, "mentions MessagePort, which belongs to the Studio's test harness. Remove it."],
    ["harness", /\bonmessage\b/gi, "mentions onmessage, which belongs to the Studio's test harness. Remove it."],
    ["harness", /__grumble/g, "mentions __grumble, which belongs to the Studio's test harness. Remove it."],
  ];

  /** The "message" event name, checked in scripts only, so page text may say "message". */
  static MESSAGE_EVENT = ["harness", /["'`]message["'`]/g, "listens for \"message\" events, which belong to the Studio's test harness. Remove it."];

  /**
   * Validate one App.
   *
   * :param html: The App's full HTML.
   * :return: {ok: true, bytes} or {ok: false, reason, field: "html", problems}.
   */
  static validate(html) {
    if (typeof html !== "string" || !html.trim()) {
      return AppValidator.refuse([{ rule: "empty", line: null, reason: "is missing. Send the full HTML document as text in html." }]);
    }
    const bytes = AppValidator.byteLength(html);
    if (bytes > AppValidator.MAX_BYTES) {
      return AppValidator.refuse([{
        rule: "size",
        line: null,
        reason: `is ${bytes} bytes; the limit is ${AppValidator.MAX_BYTES} (60 KB). Make it smaller: shorter CSS, less repeated markup, no embedded images.`,
      }], bytes);
    }

    const problems = [];
    AppValidator.checkDocument(html, problems);
    for (const rule of AppValidator.TAGS) AppValidator.find(html, rule, problems);
    for (const rule of AppValidator.NETWORK) AppValidator.find(html, rule, problems);
    const scripts = AppValidator.scriptRanges(html);
    for (const rule of AppValidator.APIS) AppValidator.find(html, rule, problems, scripts);
    for (const rule of AppValidator.HARNESS) AppValidator.find(html, rule, problems);
    AppValidator.find(html, AppValidator.MESSAGE_EVENT, problems, scripts);

    if (problems.length) {
      problems.sort((a, b) => (a.line ?? 0) - (b.line ?? 0));
      return AppValidator.refuse(problems, bytes);
    }
    return { ok: true, bytes };
  }

  /**
   * UTF-8 size of a string.
   *
   * :param text: Any string.
   * :return: Its size in bytes.
   */
  static byteLength(text) {
    return new TextEncoder().encode(text).length;
  }

  static checkDocument(html, problems) {
    if (!/^\s*<!doctype html>/i.test(html.replace(/^\uFEFF/, ""))) {
      problems.push({ rule: "doctype", line: 1, reason: "does not start with <!doctype html>. Write one complete HTML document." });
    }
    for (const tag of ["html", "head", "body"]) {
      if (!new RegExp(`<${tag}\\b`, "i").test(html)) {
        problems.push({ rule: "structure", line: null, reason: `has no <${tag}> element. Write one complete HTML document with <html>, <head> and <body>.` });
      }
    }
  }

  /**
   * Add a problem for the first match of one rule. With ranges, only matches inside them
   * count.
   */
  static find(html, [rule, pattern, reason], problems, ranges = null) {
    pattern.lastIndex = 0;
    let m;
    while ((m = pattern.exec(html)) !== null) {
      if (!ranges || ranges.some(([start, end]) => m.index >= start && m.index < end)) {
        const match = m[0].length > 80 ? m[0].slice(0, 77) + "..." : m[0];
        problems.push({ rule, line: AppValidator.lineOf(html, m.index), reason: reason.replace("{match}", match.trim()) });
        return;
      }
      if (m[0].length === 0) pattern.lastIndex++;
    }
  }

  /**
   * Where JavaScript lives: the bodies of <script> elements, inline event handler values
   * and javascript: URLs.
   *
   * :return: A list of [start, end) character ranges.
   */
  static scriptRanges(html) {
    const ranges = [];
    const patterns = [
      /<script\b[^>]*>([\s\S]*?)(?:<\/script\s*>|$)/gi,
      /\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi,
      /\bjavascript:[^"'>]*/gi,
    ];
    for (const pattern of patterns) {
      let m;
      while ((m = pattern.exec(html)) !== null) {
        ranges.push([m.index, m.index + m[0].length]);
      }
    }
    return ranges;
  }

  static lineOf(html, index) {
    let line = 1;
    for (let i = 0; i < index; i++) if (html.charCodeAt(i) === 10) line++;
    return line;
  }

  static refuse(problems, bytes = null) {
    const shown = problems.slice(0, AppValidator.MAX_PROBLEMS);
    const parts = shown.map((p) => (p.line ? `Line ${p.line}: the App ${p.reason}` : `The App ${p.reason}`));
    const hidden = problems.length - shown.length;
    const more = hidden > 0 ? ` (${hidden} more ${hidden === 1 ? "problem" : "problems"} not shown.)` : "";
    const result = {
      ok: false,
      reason: `Not saved. ${parts.join(" ")}${more}`,
      field: "html",
      problems: shown,
    };
    if (bytes !== null) result.bytes = bytes;
    return result;
  }
}
