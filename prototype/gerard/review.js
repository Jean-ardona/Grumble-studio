// Gérard's checks: plain code that reads an app's HTML without running it, plus the
// screen measurements the calling studio took. The model only words the complaints.
import { trustedHtml } from "./runtime/trusted-types.js";

export class GerardReview {
  // Gérard is 58, runs a hardware shop, reads without his glasses and has no patience.
  static MIN_FONT_PX = 14;
  static MIN_TARGET_PX = 44;
  static MIN_CONTRAST = 4.5;

  static async review(bundle) {
    if (!bundle || typeof bundle.html !== "string") {
      return { ok: false, reason: "No app was sent with the request, so there is nothing to review." };
    }
    if (typeof DOMParser === "undefined") {
      throw new Error("Reviewing an app needs a browser.");
    }
    // DOMParser builds a document without running its scripts.
    const doc = new DOMParser().parseFromString(trustedHtml(bundle.html), "text/html");
    const css = [...doc.querySelectorAll("style")].map((s) => s.textContent).join("\n");
    const findings = [];

    const bodyFont = GerardReview.cssValue(css, "body", "font-size");
    if (bodyFont && parseFloat(bodyFont) < GerardReview.MIN_FONT_PX) {
      findings.push({ rule: "text-too-small", evidence: `body font-size is ${bodyFont}` });
    }
    const fg = GerardReview.cssValue(css, "body", "color");
    const bg = GerardReview.cssValue(css, "body", "background") || "#ffffff";
    const ratio = GerardReview.contrast(fg, bg);
    if (ratio !== null && ratio < GerardReview.MIN_CONTRAST) {
      findings.push({ rule: "low-contrast", evidence: `text ${fg} on ${bg} has contrast ${ratio.toFixed(2)}:1` });
    }
    for (const input of doc.querySelectorAll("input, textarea, select")) {
      const labelled = input.id && doc.querySelector(`label[for="${input.id}"]`);
      if (!labelled && !input.getAttribute("aria-label")) {
        findings.push({ rule: "field-without-label", evidence: `<${input.tagName.toLowerCase()} id="${input.id}"> has only a placeholder` });
      }
    }
    if (!doc.documentElement.getAttribute("lang")) {
      findings.push({ rule: "no-language", evidence: "<html> has no lang attribute" });
    }
    const smallest = bundle.metrics?.smallestTargetPx;
    if (typeof smallest === "number" && smallest < GerardReview.MIN_TARGET_PX) {
      findings.push({ rule: "tap-target-too-small", evidence: `smallest button is ${smallest}px, measured by the studio's preview` });
    }

    return {
      ok: true,
      received: { bytes: bundle.html.length, sha256: await GerardReview.sha256(bundle.html) },
      verdict: findings.length ? "rejected" : "approved",
      findings,
    };
  }

  static cssValue(css, selector, property) {
    const block = css.match(new RegExp(`(^|[\\s}])${selector}\\s*\\{([^}]*)\\}`));
    const decl = block && block[2].match(new RegExp(`(^|;|\\s)${property}\\s*:\\s*([^;]+)`));
    return decl ? decl[2].trim() : null;
  }

  static contrast(a, b) {
    const la = GerardReview.luminance(a);
    const lb = GerardReview.luminance(b);
    if (la === null || lb === null) return null;
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
  }

  static luminance(hex) {
    const m = /^#([0-9a-f]{6})$/i.exec(String(hex || "").trim());
    if (!m) return null;
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16) / 255)
      .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }

  static async sha256(text) {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    return [...new Uint8Array(digest)].map((x) => x.toString(16).padStart(2, "0")).join("");
  }
}
