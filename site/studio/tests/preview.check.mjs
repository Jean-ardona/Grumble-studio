// Browser check for task 6: the visible Preview, its device frames and the harness.
// Run from Grumble-studio/: node site/studio/tests/preview.check.mjs [--shots <folder>]
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { openSite, Checks, sleep } from "./chrome.mjs";

const shotsArg = process.argv.indexOf("--shots");
const shots = shotsArg > 0 ? process.argv[shotsArg + 1] : null;

// Passes the App validator, yet still tries a remote image (the URL is built at run
// time) and throws once after load, so the Preview has something to report.
const PROBE_APP = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Probe</title>
<style>body{margin:0;font:16px system-ui} #hit{position:absolute;left:20px;top:100px;width:200px;height:60px}</style></head>
<body><h1>Probe app</h1><button id="hit" type="button">Tap me</button>
<script>
const visits = Number(localStorage.getItem("visits") || "0") + 1;
localStorage.setItem("visits", String(visits));
localStorage.setItem("width", String(innerWidth));
document.getElementById("hit").addEventListener("click", () => {
  localStorage.setItem("clicks", String(Number(localStorage.getItem("clicks") || "0") + 1));
});
const u = "ht" + "tps:" + "/" + "/example.com/pixel.png";
const img = new Image();
img.src = u;
setTimeout(() => { notDefinedAnywhere(); }, 0);
</script></body></html>`;

const RANDOM_APP = `<!doctype html><html lang="en"><head><title>Random</title></head><body>
<script>
localStorage.setItem("r", [Math.random(), Math.random(), new Date().toISOString().slice(0, 16), Date.now() > 0, crypto.randomUUID()].join("|"));
</script></body></html>`;

const LOOP_APP = `<!doctype html><html lang="en"><head><title>Loop</title></head><body><p>Loop</p><script>while (true) {}</script></body></html>`;

const CHECKS = [
  { id: "a", title: "Has a heading", steps: [], expect: [{ is: "exists", target: { text: "Probe app" } }] },
  { id: "b", title: "Has a button", steps: [], expect: [{ is: "exists", target: { role: "button", name: "Tap me" } }] },
  { id: "c", title: "Button can be clicked", steps: [{ do: "click", target: { role: "button", name: "Tap me" } }], expect: [{ is: "exists", target: { text: "Probe app" } }] },
];

const c = new Checks();
const browser = await openSite({ port: 8095, devtools: 9340 });
const ev = (expr, t) => browser.evaluate(expr, t);
const P = "window.__studio";
let exitCode = 1;
try {
  await browser.until(`!!${P}`);
  await ev("localStorage.removeItem('grumble.project.v1'), location.reload()").catch(() => {});
  await sleep(500);
  await browser.until(`!!${P} && document.readyState === 'complete'`);

  console.log("-- Empty state --");
  c.check("Preview shows its empty state with no Project", await ev(`!document.querySelector('.stage-empty').hidden && document.querySelectorAll('#preview iframe').length === 0`));

  console.log("\n-- Desktop frame --");
  const stored = await ev(`(() => {
    const s = ${P}.store;
    s.create("A probe app that checks the Preview works");
    s.beginTurn();
    s.setChecks([], ${JSON.stringify(CHECKS)});
    s.confirmChecks();
    return s.addVersion(${JSON.stringify(PROBE_APP)}, "Probe version");
  })()`);
  c.check("probe App is stored as version 1", stored.ok && stored.version === 1, JSON.stringify(stored));
  await browser.until(`${P}.store.get().previewData.visits === "1"`);
  const frame = await ev(`(() => {
    const f = document.querySelector('#preview iframe');
    const r = f.getBoundingClientRect();
    return { sandbox: f.getAttribute('sandbox'), title: f.title, csp: f.srcdoc.includes("default-src 'none'"),
      harnessFirst: f.srcdoc.indexOf('grumble-init') < f.srcdoc.indexOf('Probe app'),
      w: f.offsetWidth, h: f.offsetHeight, drawnW: r.width, url: document.querySelector('.url-text').textContent,
      label: document.querySelector('#preview .scale').textContent, scale: ${P}.preview.scale,
      fitW: document.querySelector('#preview .fit').offsetWidth };
  })()`);
  c.check("frame is sandboxed with scripts and forms only", frame.sandbox === "allow-scripts allow-forms", frame.sandbox);
  c.check("srcdoc has the CSP and the harness before the App", frame.csp && frame.harnessFirst);
  c.check("frame is named after the version", frame.title === "Your app, version 1", frame.title);
  c.check("desktop App lays out at 1280 × 760", frame.w === 1280 && frame.h === 760, `${frame.w} × ${frame.h}`);
  c.check("the App sees innerWidth 1280", (await ev(`${P}.store.get().previewData.width`)) === "1280");
  c.check("frame is drawn scaled down, never above 1", frame.scale > 0 && frame.scale < 1 && Math.abs(frame.drawnW - 1280 * frame.scale) < 1, `scale ${frame.scale.toFixed(3)}`);
  c.check("the wrapper takes the scaled size", Math.abs(frame.fitW - 1282 * frame.scale) <= 1, `${frame.fitW}px`);
  c.check("corner label gives size and scale", frame.label === `1280 × 760 · shown at ${Math.round(frame.scale * 100)}%`, frame.label);
  c.check("browser bar names the version", frame.url === "app.html · version 1 · sandboxed, no network", frame.url);

  await browser.until(`document.querySelector('[data-stat=errors]').textContent === '1'`).catch(() => {});
  const stats = await ev(`({ size: document.querySelector('[data-stat=size]').textContent, network: document.querySelector('[data-stat=network]').textContent,
    errors: document.querySelector('[data-stat=errors]').textContent, saved: document.querySelector('[data-stat=saved]').textContent,
    errorText: document.querySelector('.app-errors').hidden ? null : document.querySelector('.app-errors li').textContent })`);
  c.check("size counter shows the version's size", /^\d+\.\d KB$/.test(stats.size), stats.size);
  c.check("blocked request is counted", stats.network === "1", stats.network);
  c.check("uncaught error is counted", stats.errors === "1", stats.errors);
  c.check("uncaught error is shown under the Preview", /notDefinedAnywhere/.test(stats.errorText || ""), stats.errorText);
  const errorLine = PROBE_APP.split("\n").findIndex((l) => l.includes("notDefinedAnywhere()")) + 1;
  c.check("the error gives the line in the App's own HTML", (stats.errorText || "").startsWith(`Line ${errorLine}:`), `expected line ${errorLine}`);
  c.check("saved data counter shows the App's data", stats.saved !== "none", stats.saved);
  c.check("the App's data went to previewData, not to the Studio's storage", (await ev(`localStorage.getItem('visits') === null && ${P}.store.get().previewData.visits === "1"`)));
  if (shots) writeFileSync(join(shots, "preview-desktop.png"), await browser.screenshot());

  console.log("\n-- Phone frame --");
  await ev(`document.querySelector('[data-device=phone]').click()`);
  await browser.until(`${P}.store.get().previewData.width === "390"`);
  const phone = await ev(`(() => {
    const f = document.querySelector('#preview iframe');
    const r = f.getBoundingClientRect();
    return { w: f.offsetWidth, h: f.offsetHeight, x: r.x, y: r.y, drawnW: r.width, scale: ${P}.preview.scale,
      label: document.querySelector('#preview .scale').textContent,
      pressed: document.querySelector('[data-device=phone]').getAttribute('aria-pressed'),
      deviceH: document.querySelector('#preview .frame').offsetHeight, frames: document.querySelectorAll('#preview iframe').length };
  })()`);
  c.check("phone App area is 390 × 763", phone.w === 390 && phone.h === 763, `${phone.w} × ${phone.h}`);
  c.check("phone body is 414 × 868 (bezel, status bar, home bar)", phone.deviceH === 868, String(phone.deviceH));
  c.check("only one App frame after the switch", phone.frames === 1);
  c.check("Phone button is pressed", phone.pressed === "true");
  c.check("phone label gives size and scale", phone.label === `390 × 844 · shown at ${Math.round(phone.scale * 100)}%`, phone.label);
  c.check("the App kept its saved data across the switch", (await ev(`${P}.store.get().previewData.visits`)) === "2");
  const s = phone.drawnW / 390;
  await browser.click(phone.x + 120 * s, phone.y + 130 * s);
  await browser.until(`${P}.store.get().previewData.clicks === "1"`, 3000).catch(() => {});
  c.check("a real click on the scaled phone frame reaches the App's button", (await ev(`${P}.store.get().previewData.clicks`)) === "1");
  if (shots) writeFileSync(join(shots, "preview-phone.png"), await browser.screenshot());

  console.log("\n-- Reload --");
  await browser.reload();
  await browser.until(`!!${P} && document.querySelectorAll('#preview iframe').length === 1`);
  await browser.until(`${P}.store.get().previewData.visits === "3"`);
  c.check("after a page reload the Preview shows version 1 with its saved data", (await ev(`${P}.store.get().previewData.clicks`)) === "1");

  console.log("\n-- Test frames --");
  const runs = await ev(`(async () => {
    const { PreviewHost } = await import('/js/preview-host.js');
    const out = [];
    for (let i = 0; i < 2; i++) {
      const f = PreviewHost.createFrame({ html: ${JSON.stringify(RANDOM_APP)}, parent: document.body, test: true, width: 390, height: 600 });
      const ready = await f.ready;
      const st = await f.request('storage');
      out.push({ ready: ready.ok, r: st.data.r });
      f.remove();
    }
    const live = PreviewHost.createFrame({ html: ${JSON.stringify(RANDOM_APP)}, parent: document.body, width: 390, height: 600 });
    await live.ready;
    out.push({ r: (await live.request('storage')).data.r });
    live.remove();
    return out;
  })()`);
  const [a, b, live] = runs;
  c.check("test frames are ready", a.ready && b.ready);
  c.check("two test frames see the same Math.random and crypto.randomUUID", a.r === b.r, a.r);
  c.check("test frames' clock starts at 2027-03-15T10:00", a.r.split("|")[2] === "2027-03-15T10:00", a.r.split("|")[2]);
  c.check("Date.now() still works in test frames", a.r.split("|")[3] === "true");
  c.check("the visible Preview keeps real randomness and time", live.r !== a.r && !live.r.includes("2027-03-15T10:00"), live.r);
  c.check("test frames left nothing on the page", (await ev(`document.querySelectorAll('body > iframe').length`)) === 0);

  console.log("\n-- A hung App --");
  const hung = await ev(`${P}.store.addVersion(${JSON.stringify(LOOP_APP)}, "Endless loop")`);
  c.check("endless-loop App is stored as version 2", hung.ok && hung.version === 2, JSON.stringify(hung));
  await sleep(1500);
  const alive = await ev(`(async () => { const t = performance.now(); await new Promise((r) => setTimeout(r, 100)); return performance.now() - t < 1000; })()`, 5000);
  c.check("the Studio page answers while the App loops", alive);
  await ev(`${P}.store.makeCurrent(1)`, 5000);
  await browser.until(`document.querySelector('#preview iframe')?.title === 'Your app, version 1'`, 5000);
  await browser.until(`${P}.store.get().previewData.visits === "4"`, 5000).catch(() => {});
  c.check("making version 1 current replaces the hung frame with a working one", (await ev(`${P}.store.get().previewData.visits`)) === "4" && (await ev(`document.querySelectorAll('#preview iframe').length`)) === 1);

  const pageErrors = browser.logs.filter((l) => l.startsWith("exception"));
  c.check("no uncaught exception in the Studio page", pageErrors.length === 0, pageErrors.join(" | "));
  exitCode = c.summary();
} catch (error) {
  console.error("Check stopped:", error.stack || error.message);
  for (const line of browser.logs) console.error(line);
} finally {
  await browser.close();
  process.exit(exitCode);
}
