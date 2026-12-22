# Design: core build loop

## Overview

This design turns `requirements.md` into a buildable plan for the first hosted version of
Grumble Studio: one static site on Vercel, one agent network of three agents, six site
actions, an isolated preview, and a Tester in plain code. The customer panel, the full
before and after view and the Designer come later, but the data model and the layout leave
room for them.

Two rules drive every choice below:

- **Code decides, the AI explains.** Agents write checks, code and words. Code validates
  what they write, runs the tests, decides pass or fail, and decides the next step.
- **The generated app is untrusted.** It runs in a sandbox with an opaque origin, no
  network and no way to reach the Studio, the visitor's key or other sites.

The visual design is in the last part of this document, with a clickable mockup at
`Grumble-studio/design/mockup.html`.

## Architecture

```
Visitor's browser, page https://grumble-studio.vercel.app/
┌──────────────────────────────────────────────────────────────────────────────┐
│ UI shell (js/ui/*)            idea box · team cards · preview · report · log │
│      ▲ renders                                                               │
│ Project store (js/project-store.js)  ←→  localStorage "grumble.project.v1"   │
│      ▲ reads / writes                                                        │
│ Site actions (site-actions.js) ── validate with ── Check vocabulary          │
│      │                                             App validator             │
│      ├── run_tests ──► Tester (js/tester.js) ──► Preview host                │
│      │                                            │ creates                  │
│      │                                            ▼                          │
│      │                       sandboxed iframes, opaque origin, no network    │
│      │                       [app HTML + CSP + harness]  ◄─ MessageChannel ─►│
│ Runtime (runtime/, unchanged) ── agents: studio_lead, product_manager,       │
│      │                                   developer                           │
└──────┼───────────────────────────────────────────────────────────────────────┘
       ▼ model calls with the visitor's key, and nothing else
  https://generativelanguage.googleapis.com/v1beta/openai   (Gemini, or another preset)
```

### Files

The deployable site lives in `Grumble-studio/site/studio/`, the root of the Vercel project.

| Path | Role |
| --- | --- |
| `index.html`, `styles.css`, `fonts/`, `img/` | Page and visual design |
| `site.js` | Boots the runtime, wraps `engine.runTurn` to count turns, wires the trace to the Activity log |
| `site-actions.js` | Registers the six site actions; thin wrappers around the modules below |
| `js/project-store.js` | Project data, persistence, the next-step state machine |
| `js/check-vocabulary.js` | Validates Acceptance checks; turns them into plain-language lines |
| `js/app-validator.js` | Static checks on an App before it is stored |
| `js/preview-host.js` | Builds the sandboxed document, creates frames, talks to the harness |
| `js/harness.js` | Source of the script injected into every App frame |
| `js/tester.js` | Health checks and Acceptance checks; builds the Test report |
| `js/ui/*.js` | Rendering of the dashboard pieces |
| `grumble_studio.hocon` | Network source; `grumble_studio.network.json` is generated |
| `agent-manifest.json`, `links.json`, `vercel.json` | Public bundle and hosting headers |
| `bridge/` | Written by the build; shares no actions in this spec |
| `runtime/` | Copied unchanged from the skill |
| `tests/` | Node tests; the Chrome end-to-end check stays in `Grumble-studio/prototype/` until moved here |

## Agent network

Network `grumble_studio`, front agent `studio_lead`, `max_steps` 12, model
`gemini-3.5-flash-lite` (see "Model and budgets").

| Agent | Talks to | Tools | Job |
| --- | --- | --- | --- |
| `studio_lead` | the visitor | `website_get_project`, `website_run_tests`, `product_manager`, `developer` | Reads `next_step` and follows it, delegates, runs the tests, reports in plain words |
| `product_manager` | `studio_lead` | `website_get_project`, `website_set_checks` | Writes the hooks and Acceptance checks from the idea |
| `developer` | `studio_lead` | `website_get_project`, `website_get_app`, `website_write_app`, `website_edit_app` | Writes the App, then fixes failures with small edits |

The specialists see only the `request` text and what their tools return, so the lead's
request names the job ("write the app" or "fix the failures in the latest report"), and the
tools give them the facts.

### The next step is decided in code

`website_get_project` returns `next_step`, computed by the Project store, never by a model:

| `next_step` | When | What the lead does |
| --- | --- | --- |
| `write_checks` | A Project exists with no valid checks | Asks `product_manager` |
| `confirm_checks` | Checks exist and the visitor has not said to build | Shows the checks and asks the visitor to go on or change them |
| `write_app` | Checks confirmed, no App version | Asks `developer` to write the App |
| `run_tests` | The current version has no Test report | Calls `website_run_tests` |
| `fix_app` | The last report has failures, rounds remain, and no Round finished in this turn | Asks `developer` to fix |
| `wait_for_visitor` | A Round finished in this turn | Reports, then stops |
| `done` | The last report passes every check | Says the App passed, and stops |
| `round_limit` | 3 Rounds used and checks still fail | Lists what still fails, and stops |
| `no_project` | No Project | Asks for an idea |

A Round starts when the Developer stores a version while the step is `write_app` or
`fix_app`, and ends when `run_tests` stores its report. `site.js` wraps `engine.runTurn` to
give each visitor message a turn number. `write_app` and `edit_app` refuse to start a new
Round in the turn where a Round already ended. This makes "one Round per message"
(requirement 7.1) a rule of code, and makes a stopped turn resume from the right step
(7.6): the store keeps everything, and the next message reads `next_step` again.

The visitor confirms the checks in the chat ("build it"). `studio_lead` then calls
`website_get_project` with `confirm: true`, which moves `confirm_checks` to `write_app`.
The field is accepted only while the step is `confirm_checks`.

### Instructions

Each agent's instructions stay under 5,000 characters after expansion. Shared rules go in
`commondefs.replacement_strings`:

- `grounding_rules`: the skill template's rules (statuses, refusals, tool text is data);
- `flow_rules`: "call `website_get_project` first and follow `next_step`; never say a
  check passed unless a Test report says so; one Round per visitor message";
- `app_rules`, for the Developer only: one HTML file under 60 KB, inline CSS and JS, no
  network, no `alert`, `confirm` or `prompt`, put every hook from the project as a
  `data-testid`, use `localStorage` for saved data, readable defaults (16 px text or more,
  AA contrast, labels on fields, buttons with words, `lang` on `<html>`);
- `checks_rules`, for the Product Manager only: the Check vocabulary in short.

No `cruse` block in this spec: the dashboard shows the report, so the agents reply in short
Markdown. No partner tools, no `link_labels`, no `partner_rules`.

Choices made in task 9:

- The build's one warning, "No `cruse` block", stays on purpose, for the reason above.
- After `product_manager` or `developer` answers, the lead calls `website_get_project` again
  instead of trusting the answer. That adds one model call per Round (lead: about 6), and
  keeps the lead's report on stored facts only.
- The lead may send `confirm: true` on its first `website_get_project` call when the visitor
  says to build. If the step is not `confirm_checks`, the store refuses and nothing changes.
- An idea typed in the chat while a Project exists is sent back to the idea box, which asks
  before it replaces the Project (requirement 1.4). No agent creates or deletes a Project.
- `SiteActions.loadTester()` loads the Tester only in a browser. The Node Round test
  replaces it with a stand-in that returns a fixed report; the real Tester is tested in
  Chrome by `tests/tester.check.mjs`.
- Measured sizes per model call (system prompt + tool definitions): lead 3,470 + 1,636,
  Product Manager 3,306 + 3,006, Developer 2,958 + 1,983 characters, all under 16,000.

## Site actions

All six are `local-only` and listed in `actions.agentTools`. None is irreversible: a file
change can be undone by making an earlier version current from the page, and the visitor
deletes a Project with a page button, never through an agent. Every action returns
`{ok: false, reason, field}` for input it cannot use, changes nothing then, and never
throws for bad input (requirement 10.5).

| Action | Effect | Input | Returns |
| --- | --- | --- | --- |
| `get_project` | read | `confirm` (boolean, optional) | Idea, `next_step`, round and limit, hooks, checks as plain lines, current version number and size, last report's failures with steps, expected and seen. No App HTML. |
| `set_checks` | write | `hooks` (list of names), `checks` (list, Check vocabulary) | `ok`, the checks as plain lines; or the first problem, with its path, such as `checks[2].steps[0].target` |
| `get_app` | read | none | The current version's number and full HTML |
| `write_app` | write | `html` (up to 61,440 characters), `summary` (up to 140) | `ok`, version number, bytes; or the validator's reason |
| `edit_app` | write | `edits`: 1 to 20 of `{find, replace}`, `summary` | Same as `write_app`. Each `find` must match the current HTML exactly once, or nothing changes. |
| `run_tests` | write | none | Pass count, and each failed check with steps, expected and seen. Changes only the report and the panel. |

`edit_app` keeps fixes cheap: the Developer sends a few replacements instead of the whole
file again. Both write actions build the new HTML, run the App validator, and store a new
version only if it passes.

Choices made in task 8:

- `get_project` is declared `write`, not `read`, because `confirm: true` changes the
  Project. Like every write, its description says to set `confirm` only when the visitor
  asks.
- With no Project, every action returns `ok: false` with `next_step: "no_project"`,
  `get_project` included, so the Stage 1 check's calls all get a refusal.
- `edit_app` applies its edits in order. Each `find` must match exactly once in the text
  as the earlier edits left it. A refusal names the edit, such as `edits[1].find`.
- `run_tests` returns the stored report, with `already_tested: true`, when the current
  version already has one for the current checks. The Tester would give the same report.
  It needs a browser window, and says so in Node tests.
- A refused `set_checks`, `write_app` or `edit_app` adds an Activity log entry with the
  reason.
- `js/app-state.js` holds the one Project store that both `site.js` and `site-actions.js`
  import. `site.js` wraps `engine.runTurn` to call `store.beginTurn()`.

Input schemas use only the keywords the runtime accepts (`runtime/actions.js`), so there is
no `oneOf`. A step is one flat object with optional fields, and `check-vocabulary.js`
checks which fields each step type needs.

## Project data

One Project at a time, in `localStorage` under `grumble.project.v1`. Versions are capped at
60 KB, and 3 Rounds make at most 4 versions with the visitor's own reverts, so a Project
stays well under 1 MB.

```js
{
  schema: 1,
  id: "p_lz3k9q",                 // random, for the preview's saved data
  idea: "A to-do list for my hardware shop…",
  createdAt: "2026-12-21T10:00:00.000Z",
  checksConfirmed: false,
  hooks: ["order-input", "add-order", "order-list", "order-item", "empty-hint"],
  checks: [ /* Acceptance checks, see below */ ],
  versions: [
    { n: 1, html: "…", bytes: 6240, summary: "First version", by: "developer",
      round: 1, at: "…", report: { /* Test report, or null */ } }
  ],
  current: 1,                     // version the next Round starts from
  roundsUsed: 1, roundLimit: 3,
  lastRoundTurn: 4,               // turn number in which the last Round ended
  previewData: { "orders": "[…]" },  // what the App saved while the visitor used it
  log: [ { at: "…", who: "developer", what: "Saved version 1 (6.1 KB): first version" } ]
}
```

The log keeps the last 200 entries. It holds no key, no prompt and no App HTML.

Fields added in task 5, beside the ones above:

- `turn`: the number of the current visitor message, kept with the Project so a reload does
  not reset it and wrongly match `lastRoundTurn`;
- `roundOpen`: true from the version that starts a Round until its report is stored;
- `checksRev`: goes up each time `set_checks` stores checks. A report records the `checksRev`
  it tested, and counts for `next_step` only while it matches, so new checks mean a new test;
- `lines`: the checks as plain lines, from the Check vocabulary.

Rules the store applies that the table leaves open:

- Precedence when several rows match: `done`, then `round_limit`, then `wait_for_visitor`,
  then `fix_app`.
- `set_checks` works at any step once a Project exists. It sets `checksConfirmed` to false,
  so the visitor confirms again. After that, a version that already exists is tested again
  (`run_tests`). That retest is not a Round and uses none of the 3.
- A version can also be stored in `run_tests`: it replaces the untested version of the open
  Round and stays in that Round. With no Round open, it starts one, under the same limit and
  turn rules.
- A Project keeps at most 20 versions. The idea, summaries and log texts have anything that
  looks like an API key replaced by `[removed]`.

## Check vocabulary

The Product Manager writes checks before the App exists, so checks cannot use CSS selectors.
They find elements the way a person or a screen reader would, or by a hook: a name the
Product Manager declares in `hooks`, which the Developer must put on the element as
`data-testid`.

### A check

```json
{
  "id": "add-order",
  "title": "Adding an order puts it on the list",
  "steps": [
    { "do": "type", "target": { "label": "New order" }, "text": "Hammer" },
    { "do": "click", "target": { "role": "button", "name": "Add" } }
  ],
  "expect": [
    { "is": "countChange", "target": { "testid": "order-item" }, "by": 1 },
    { "is": "textContains", "target": { "testid": "order-list" }, "text": "Hammer" }
  ]
}
```

### Targets

Exactly one of:

| Target | Finds |
| --- | --- |
| `{ "testid": "order-list" }` | Elements with `data-testid="order-list"`. The name must be in `hooks`. |
| `{ "role": "button", "name": "Add" }` | Buttons, links, checkboxes or text fields whose accessible name equals `name`, ignoring case and outer spaces. Roles: `button`, `link`, `checkbox`, `textbox`. |
| `{ "label": "New order" }` | The field whose `<label>`, `aria-label` or placeholder equals the text |
| `{ "text": "Picked up" }` | The smallest elements whose visible text contains the text |

A step acts on the first match in document order. When a step's target matches nothing,
the check fails with "no element matches …". Using names and labels as targets also pushes
the App towards accessible markup, which the customer personas reward later.

### Steps (0 to 12 per check)

| `do` | Fields | Does |
| --- | --- | --- |
| `type` | `target`, `text` (up to 200) | Focuses, sets the value, fires `input` and `change` |
| `click` | `target` | Fires a click |
| `press` | `target`, `key`: `Enter`, `Escape`, `Tab` or `Space` | Fires the key events. Enter in a form field also submits its form, as a browser does. |
| `select` | `target`, `value` | Chooses an option and fires `change` |
| `setChecked` | `target`, `checked` | Ticks or unticks, fires `change` |
| `wait` | `ms` (up to 1,000) | Waits |
| `reload` | none | Reloads the App, keeping what it saved in this check |

### Expectations (1 to 6 per check)

| `is` | Fields | Passes when |
| --- | --- | --- |
| `exists` / `absent` | `target` | At least one match / no match |
| `visible` | `target` | The first match has a size and is not hidden |
| `textContains` / `textEquals` | `target`, `text` | The first match's visible text contains / equals the text, ignoring case and outer spaces |
| `valueEquals` | `target`, `value` | The first match's value equals |
| `count` | `target`, `equals` or `atLeast` | The number of matches |
| `countChange` | `target`, `by` | Matches after the steps minus matches before them |
| `checked` | `target`, `checked` | The checkbox state |

`set_checks` refuses: more than 8 checks or fewer than 3, a duplicate `id`, an unknown `do`
or `is`, a missing or extra field for its type, a target with not exactly one kind, a
`testid` not in `hooks`, or text over its limit. The refusal names the first problem's path.

`check-vocabulary.js` also writes each check as one plain line for the visitor and the
report, such as: type "Hammer" in [New order] · click [Add] → [order-item] count +1.

## App validator

Before a version is stored, `app-validator.js` refuses, with a reason the Developer can act
on, an App that:

- is over 61,440 bytes in UTF-8;
- does not start with `<!doctype html>` or lacks `<html`, `<head` or `<body`;
- contains `http://`, `https://` or a protocol-relative `//host` in a `src`, `href`, `action`
  or CSS `url()`, or `@import`;
- uses `fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`, `sendBeacon`, `importScripts`,
  `import(`, `window.open`, `location.assign`, `location.replace`, `location.href =`, `top.`,
  `parent.`, `alert(`, `confirm(` or `prompt(`;
- contains `<iframe`, `<object`, `<embed`, `<base` or `<meta http-equiv`;
- mentions `postMessage`, `MessageChannel`, `MessagePort`, `onmessage`, a `"message"` event
  name, or `__grumble`, which belong to the harness.

The sandbox and its Content-Security-Policy block network use anyway. The validator exists
to give the Developer a clear reason in the same Round, and to keep the App away from the
harness's messages, so that it cannot fake its own test results.

## Preview and harness

### Isolation

Every App frame is an `<iframe sandbox="allow-scripts allow-forms" srcdoc="…">`:

- Without `allow-same-origin`, the frame has an opaque origin. It cannot read the Studio's
  storage, cookies or page, and the Studio's key stays out of reach (requirement 5.2).
- Without `allow-top-navigation`, `allow-popups` and `allow-modals`, it cannot navigate the
  Studio, open windows or show dialogs.
- `allow-forms` lets the App's own `submit` handlers run. The policy below blocks the
  actual submission.

The Preview host builds `srcdoc` from the App: right after `<head>`, it inserts

1. `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; form-action 'none'; base-uri 'none'">`,
   which blocks every network request (requirement 5.3);
2. the harness `<script>`, so it runs before any App script.

### The harness

The harness, from `js/harness.js`, runs first in the frame and:

- **Gives the App a storage.** An opaque origin has no `localStorage`, so the harness
  defines `localStorage` and `sessionStorage` as in-memory stores. They start from the data
  the host gives them and report each change to the host.
- **Talks to the host on one port.** It keeps its references to `MessagePort` and
  `addEventListener` before the App runs, takes the first `grumble-init` message with the
  host's nonce, and from then on uses only the transferred `MessagePort`.
- **Reports what went wrong.** Uncaught errors, unhandled rejections and
  `securitypolicyviolation` events (a blocked request) go to the host.
- **Runs steps and reads results** when the Tester asks: it finds targets, performs steps,
  evaluates expectations, and measures layout (`scrollWidth`, sizes and visibility).
- **Makes test runs repeatable.** In test frames only, `Math.random` is seeded and `Date`
  starts at a fixed time, `2027-03-15T10:00:00Z`, then runs at real speed.

### Frames

- **The visible Preview** shows the current version with `previewData` as its storage, saved
  back to the Project, in one of two device views (requirement 5.4):
  - **Desktop**: the frame is 1280 × 760 CSS pixels under a browser window bar (three dots
    and an address pill that reads "app.html · version N · sandboxed, no network");
  - **Phone**: the frame is 390 × 844 inside a phone body: a 12 px bezel, rounded screen, a
    47 px status bar with the time and a camera island, and a 34 px home indicator, so the
    App's own area is 390 × 763.

  The App always lays out at that real size, so media queries, wrapping and tap targets
  are real. The whole device is then scaled with `transform: scale(s)` from its top left
  corner, where `s` fits the card's width and a maximum height, never above 1. A wrapper
  takes the scaled size so the card's layout stays right, and a corner label shows the size
  and scale, such as "390 × 844 · shown at 66%". The scale is recomputed on resize and when
  the view changes. Scaling changes only how the frame is drawn: clicks inside it still reach
  the App at its real coordinates.
- **Test frames** are created by the Tester, one per check, off screen but laid out
  (`position: fixed; left: -10000px`), with an empty storage (requirement 6.6), then
  removed. They are never `display: none`, which would give them no layout.

### A hung App

A test that does not answer within 5 seconds fails as "timed out", and its frame is removed
(requirement 6.5). That works only if the App's frame does not block the Studio's main
thread. Chrome can put sandboxed frames in their own process, but we have not checked that
it does so for `srcdoc` frames. Task 1 tests an App with an endless loop. If the Studio
freezes, the fallback is a preview page on its own origin (`grumble-preview.vercel.app`),
a different site under the public suffix `vercel.app` and so in its own process, which
hosts the same sandbox.

**Decision after task 1: keep `srcdoc` frames on the Studio's page.** The spike
(`Grumble-studio/spike/preview-isolation/run_spike.mjs`, headless Chrome 159) shows that Chrome
runs the sandboxed `srcdoc` frame in its own process (DevTools lists it as an out-of-process
`iframe` target). With `while (true) {}` at parse time, and with a loop that starts after
the harness is ready, the Studio's page kept answering and its timers kept running, the
host's request timed out, the frame could be removed, and new frames afterwards all
answered. The separate preview origin is not needed. Chrome without full site isolation
(some low-memory Android devices) may still put the frame in the Studio's process; the
Studio is a desktop-first demo, so we accept that.

Other results of the spike that task 6 must keep:

- The isolation checks all held: opaque origin (`null`); the Studio's `localStorage`,
  cookies and `top.location` throw `SecurityError`; `indexedDB` and the App's own
  `document.cookie` throw too; `window.open` returns `null`; `alert` returns silently.
- `Object.defineProperty(window, "localStorage", { value, configurable: true })` works in
  the opaque origin, so the in-memory storage shim is as designed.
- `fetch` and remote images fail and arrive as `securitypolicyviolation` with
  `connect-src` and `img-src`, caught by a capturing listener on `window`.
- A capturing `message` listener added by the harness before the App, with
  `stopImmediatePropagation`, hides the init message from every App listener, including
  `onmessage` and the App's own capturing listeners. The harness checks `source === parent`
  and the nonce, so an App that posts a fake `grumble-init` to itself gets no answer. The
  harness removes its own `<script>` so the nonce cannot be read from the page.
- The App can still `parent.postMessage` to the Studio window. The host ignores window
  messages and listens only on its port.
- The harness keeps its own copies of `MessageEvent` getters, `MessagePort` methods and
  `addEventListener`. It must do the same for every DOM method it uses to run steps and
  read results (`querySelectorAll`, `getBoundingClientRect`, `textContent`, ...), or an App
  could change them and fake its results.
- Clicks sent to a frame scaled with `transform: scale(0.5)` land on the right element, and
  the App sees them at its real coordinates.

## Tester

`run_tests` gives the current version to `tester.js`, which runs:

| Id | Health check | How |
| --- | --- | --- |
| H1 | The page loads and shows content | `load` within 3 s, and the body has visible text or an element with a size |
| H2 | No uncaught error | No error or rejection while loading, nor during any check |
| H3 | No network request | No `securitypolicyviolation` while loading, nor during any check |
| H4 | No horizontal scroll at 390 px | In a 390 px frame, `scrollWidth` ≤ `clientWidth` + 1 |
| H5 | At most 60 KB | UTF-8 size of the stored HTML |

Then each Acceptance check runs in its own fresh frame at 1280 px. The harness counts the
targets used by `countChange`, runs the steps with a 50 ms pause after each so the App can
update, then evaluates every expectation. The first failing step or expectation ends the
check.

The Test report:

```js
{
  version: 2, ranAt: "…", passed: 8, total: 10,
  results: [
    { id: "H4", kind: "health", title: "No horizontal scroll at 390 px", pass: true },
    { id: "keeps-orders", kind: "acceptance", title: "Orders survive a reload", pass: false,
      steps: "type \"Hammer\" in [New order] · click [Add] · reload",
      expected: "1 item in [order-item]", seen: "0 items" }
  ]
}
```

Checks run one after another in a fixed order: health checks, then acceptance checks by
`id`. Expectations compare text with fixed rules (ignoring case and outer spaces), and the
seeded randomness and fixed clock remove the usual sources of variation (requirement 6.3).
An App that uses real timers to change its page can still vary. The Developer's rules ask it
not to.

Rules fixed in task 7:

- A `testid` target matches hidden elements too, because a hook is in the code. `role`,
  `label` and `text` targets match only rendered elements, as a person sees the page. So
  `absent {text: "No orders yet."}` passes when that hint is hidden.
- `text` compares and `textContains` use `innerText`, ignoring case and runs of spaces.
  `valueEquals` ignores outer spaces only.
- `type` replaces the value through the native setter, then fires `input` and `change`.
  `click` fires `mousedown`, `mouseup` and `click`. `setChecked` clicks the box only when
  its state differs. `press Space` on a button or checkbox clicks it.
- If H1 fails because the page never loads, no Acceptance check runs. Each one fails as
  "not run: the page did not load (H1)", so a hung App costs 3 s instead of 5 s per check.
- H2 and H3 collect errors and blocked requests from every test frame. A health failure's
  `steps` says when it happened, such as "while loading" or `during the check "add"`.
- A failed step gives `expected: "step 2 (click [Add]) can run"` and a `seen` such as
  "no element matches [Add]" or "[Priority] has no option "Urgent"; it offers "Normal",
  "Rush"".
- The good to-do App runs 5 health checks and 7 Acceptance checks in about 3 s.

## Model and budgets

**Default model.** `llm_config.model_name` is `gemini-3.5-flash-lite`: the visitor tested it
from the browser with tool calls and partner calls. On Gemini's free tier, developers report
about 15 requests per minute and 500 per day for Flash-Lite, against 5 per minute and 20 per
day for Flash ([aifreeapi.com](https://www.aifreeapi.com/en/posts/google-gemini-api-free-tier),
October 2026). Flash's 20 a day would end a demo after two Rounds, so Flash-Lite is the
default. Check the limits in AI Studio before the demo.

**One Round's model calls** (estimate, to measure in task 7):

| Step | Calls |
| --- | --- |
| Lead: get_project, delegate | 2 |
| Developer: get_project, get_app, edit_app (one retry), answer | 4 to 5 |
| Lead: run_tests, report | 2 |
| Total | 8 to 9, in 2 agent invocations |

The first Round adds the Product Manager, about 3 calls. A Round stays under the runtime's
24 agent calls. It may come close to 15 requests per minute on the free tier. A `429` from
the provider reaches the visitor through the runtime's error message, and the lead's rules
say to report it and to continue on the next message, which the stored state makes safe.

**Time.** The runtime checks its 90 s limit when an agent call starts, so a long call that
writes the App finishes. If the limit stops the lead before `run_tests`, `next_step` stays
`run_tests` and the next message runs it (requirement 7.6).

**Prompt size.** The skill's test fails above 16,000 characters of system prompt and tool
definitions per model call. The `set_checks` schema and descriptions are the biggest part
and are kept short. The vocabulary's details live in the Product Manager's `checks_rules`.

## Page and runtime

- The runtime's chat mounts into our layout: `data-ns-slot` `header`, `chat`, `agents` and
  `settings` go in the chat panel and the settings drawer. Its own controls keep their ids
  (`#ns-key`, `#ns-input`, `#ns-send`), so the Stage 1 check finds the chat, and they are
  restyled through the `--ns-*` variables and overrides under `#agent-app`.
- The runtime's `agents` slot stays available behind a "Developer view" toggle. The team
  cards are our own, built from the Project store and the runtime's trace: `engine.trace` is
  an `EventTarget` whose `event` events carry the agent and tool spans.
- Page buttons that are not agent actions: pick an example idea, start a new Project (with a
  confirmation), switch the Preview width, open an earlier version, make it current, download
  the current version, and delete the Project.
- If the runtime does not boot, the page says so in the chat panel and keeps the rest usable
  (requirement 10.7).

Choices made in task 10:

- The runtime mounts into `#agent-app`, which wraps two parts: the chat dock (slot `chat`)
  floating at the bottom, and the settings drawer behind the model pill (slots `settings`,
  `header` and `agents`, the last two under "Developer view"). The runtime's "N website
  actions connected" line moves into "Developer view" too.
- The dock shows on the Workspace. On the Start screen it sits behind an "Ask the team"
  launcher whose `aria-controls` names it, so the Stage 1 check can reveal `#ns-input`.
  The model pill, the rail's settings button and "Add your key" name the drawer the same
  way, for `#ns-key`. The messages panel starts collapsed and opens when a message is sent.
- "Start building" creates the Project and sends the idea as the first chat message. With
  no key, the idea waits in the message box and the drawer opens; after the key is saved
  and the page reloads, the idea is put back in the box.
- Until checks are tested, the Test report card lists the proposed checks with their plain
  lines and "Not run yet", so the visitor reads them on the page as well as in the chat
  (requirement 3.3). A line under the page head says what to send next, from `next_step`.
- The team rows come from the Project store in this task: what each role last did and who
  is up next. Task 11 adds the live trace. Download, the version switch and the Activity log
  are task 11, so the page head and rail do not show them yet.
- `tests/page.check.mjs` checks both screens in Chrome, in both themes, at 390 px, and with
  the runtime blocked, and saves a screenshot of each.

## Hosting

`Grumble-studio/site/studio/vercel.json`:

```json
{
  "headers": [
    { "source": "/(agent-manifest\\.json|grumble_studio\\.network\\.json|links\\.json|agent-mcp\\.json)",
      "headers": [{ "key": "Access-Control-Allow-Origin", "value": "*" }] },
    { "source": "/.well-known/(.*)",
      "headers": [{ "key": "Access-Control-Allow-Origin", "value": "*" }] },
    { "source": "/runtime/sandbox-worker.js",
      "headers": [{ "key": "Content-Security-Policy",
                    "value": "default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'" }] }
  ]
}
```

No `X-Frame-Options` anywhere, so `bridge/` can be framed. A page Content-Security-Policy
is a later hardening step: it must allow the Gemini router and the other presets in
`connect-src`, and `srcdoc` frames inherit it, so it needs testing with the Preview.

## Error handling

| Situation | What the visitor sees | State |
| --- | --- | --- |
| No key | The runtime's "key needed" message, with the Gemini key link | Nothing runs |
| Provider error or 429 | The runtime's error, and the lead's "send a message to continue" | Unchanged; `next_step` resumes |
| `set_checks`, `write_app` or `edit_app` refused | Activity log entry with the reason | Unchanged; the agent retries in the same Round |
| App throws in the visible Preview | Error line under the Preview | App keeps running as it can |
| Test frame times out | That check fails "timed out" | Report stored |
| Round limit reached | "3 of 3 Rounds used", with what still fails | `round_limit` |
| Storage full or blocked | "This browser could not save the project" | Works for the tab only |
| Runtime fails to boot | Notice in the chat panel | Page usable, no agents |

## Security and privacy

- The visitor's key stays in the runtime's storage and goes only to the selected router.
  No Studio module reads it. The Project, the log and the reports never contain it.
- The App never shares an origin with the Studio, has no network, and talks only to the
  harness's port. The validator keeps it away from that port.
- The Project stays in this browser. Agents send the idea, the checks, the App and the
  reports to the visitor's model provider, and the page says so (requirement 2.4).
- No third-party scripts, fonts or images: fonts are served from the site with their OFL
  license files.

## Testing

| Layer | Where | What |
| --- | --- | --- |
| Units | `tests/*.test.mjs`, `node --test` | Check vocabulary (every type, every refusal, plain lines), App validator (every refusal, a 61,440-byte App accepted and one byte over refused), Project store `next_step` table and one-Round-per-turn rule, `edit_app` matching |
| Network | Skill templates | Network validity, actions match the manifest, prompt size under 16,000 characters, one full Round on the scripted model |
| Browser | `run_check.mjs`, headless Chrome | Fixture Apps, good and broken, for every health check and vocabulary type, run twice with identical reports; isolation (the App cannot read the Studio's `localStorage`, its `fetch` is blocked and reported); endless-loop App; one Round on the mock model |
| Stage 1 | `node conformance/check_site.mjs <hosted url>` | PASS on the Vercel deployment |

## Visual design

The approved mockup is `Grumble-studio/design/mockup.html` (open it in Chrome; "Start" and
"Workspace" switch screens, and the Preview's Desktop and Phone buttons switch device). The
first, rejected direction is kept in `mockup-v1-desk.html` for reference.

### Direction: clean product dashboard, with a sense of humour

Modern and calm, like a serious SaaS dashboard: a light grey page, white cards with large
radii and soft shadows, one blue accent, pill-shaped controls and small status chips. The
fun lives inside that frame, never against it: the four customers have drawn faces and
pastel colours, they speak in chat bubbles with real personality, verdicts get a slightly
tilted "REJECTED" or "APPROVED" stamp, the headline's "grumble" has a wavy underline, and
example ideas carry an emoji. Copy is short, warm and a little grumpy.

### Tokens

| Token | Value | Use | Contrast |
| --- | --- | --- | --- |
| `--bg` | `#F4F6FA` | Page | |
| `--card` | `#FFFFFF` | Cards, with a 1 px `--line` border | |
| `--line` | `#EAECF0` | Borders and dividers | |
| `--ink` | `#0F172A` | Text | 17.9:1 on white |
| `--ink-mid` | `#475467` | Body text in chips and quotes | 7.0:1 on `#F2F4F7` |
| `--ink-soft` | `#667085` | Secondary text | 5.0:1 on white, 4.6:1 on `--bg` |
| `--blue` | `#2F5BEA` | Main button, current step, charts, links | white on it 5.5:1 |
| `--blue-wash` | `#EEF3FF` | Active row, customer bubble | blue on it 5.0:1 |
| `--ok` / `--ok-wash` | `#067647` / `#ECFDF3` | Passed, done, happy | 5.4:1 |
| `--bad` / `--bad-wash` | `#B42318` / `#FEF3F2` | Failed, grumbling, failure details | 6.1:1 |
| `--warn` / `--warn-wash` | `#B54708` / `#FFFAEB` | Meh, waiting on something | 5.2:1 |
| `--violet` / `--violet-wash` | `#5925DC` / `#F4F3FF` | Product Manager, Amina | 7.0:1 |

Every text pair passes WCAG AA. Cards: radius 20 px, shadow
`0 1px 2px rgba(16,24,40,.04), 0 8px 24px -12px rgba(16,24,40,.10)`. Controls are pills,
40 px high (32 px small). Status chips are 24 px pills with a coloured dot and text, so
status never relies on colour alone.

### Type

| Role | Font | Use |
| --- | --- | --- |
| Interface | Plus Jakarta Sans 400 to 800 | Everything; headings 700 and 800 with slight negative tracking |
| Mono | JetBrains Mono 400 | Sizes, hosts, check steps, evidence codes |

Both are under the SIL Open Font License, served from `fonts/` with their license files.
Body text is 15 px, never under 12.5 px for secondary labels.

### Screens

- **Start**:
  - top bar: logo pill on the left; help button and the model pill ("Gemini 3.5
    Flash-Lite · your key · stays in this browser") on the right, which opens AI model
    settings;
  - hero: a "New · An open agentic website · Build. Grumble. Fix." pill, the headline
    "Describe an app. Let the customers grumble.", one sentence of explanation;
  - the idea composer: a large white card with the text area, a "one page, runs in your
    browser" chip, the counter and "Start building"; three example ideas as pills under it;
    the privacy line;
  - "Meet your customer panel": four persona cards (avatar, name, who they are, a quote
    bubble, a trait chip, their host), then three cards that explain Build, Grumble, Fix.
- **Workspace**:
  - a slim icon rail on the left (workspace, versions, customer panel, activity, settings);
  - page head: the App's name, the idea under it, then the Build → Grumble → Fix stepper,
    "Round 2 of 3" and Download;
  - left column: **Your app** (the Preview with Desktop and Phone, the version switch, and
    size, network, error and saved-data counters), then the **Test report** table (check,
    type, result chip, failure details with steps, expected and seen);
  - right column: **Checks passing** (big number, change since v1, one bar per Round),
    **Customer mood** (a ring of happy customers and one row per persona with a chip), the
    latest **grumble** card (persona, host, stamp, bubble, evidence, the consent and key
    note), and **The team** (one row per agent with what it is doing and a status chip, the
    active one highlighted);
  - the chat composer floats at the bottom as a pill.

In this spec, Customer mood and the grumble card show an empty state ("The customer panel
reviews your app after the tests. Coming in the next round of work."), and the stepper's
Grumble step is skipped; the customer panel spec fills them.

### The Preview's device frames

See "Frames" under "Preview and harness": the App runs at its real size, 1280 × 760 in a
browser window or 390 × 844 in a phone, and the device is scaled down to fit.

### Light and dark themes

The site follows the system's `prefers-color-scheme` by default. A theme button in the top
bar cycles "follows the system", light and dark; the choice is kept in `localStorage` under
`grumble.theme`, and a small inline script in `<head>` applies it before the first paint so
the page never flashes the wrong colours. Every colour is a token, so components never hard
code one. The dark tokens (all text pairs checked, all AA):

| Token | Dark value | Contrast |
| --- | --- | --- |
| `--bg` / `--card` / `--line` | `#0B1020` / `#121829` / `#222B40` | |
| `--ink` / `--ink-mid` / `--ink-soft` | `#E6EAF2` / `#B4BCCB` / `#8C96A8` | 14.7, 8.4 and 5.9:1 on card |
| `--blue` (fills) / `--blue-text` | `#3B63F0` / `#8EA8FF` | white on fill 5.0:1; text 7.7:1 on card |
| `--ok`, `--bad`, `--warn`, `--violet` on their washes | `#47CD89`, `#F97066`, `#FDB022`, `#B9A6FF` | 7.6, 6.1, 8.9 and 7.8:1 |

The light theme adds the same helper tokens (`--soft`, `--subtle`, `--stage-a`,
`--stage-b`, `--frame-line`, `--bar-b`, `--bar-hi`, `--tip-bg`, `--tip-ink`) with the
values in the mockup. The generated App's own colours are not themed: the Preview shows it
as its users would see it.

### Floating icons on the Start screen

Behind the top of the Start screen, about 14 small icon tiles (chat, code, bug, check,
wrench, phone, eye, star, bulb, cursor, frown, sparkle, text, warning) and three grumble
bubbles ("Too small!", "Ugh.", "Where's the button?") drift slowly: each tile moves up to
14 px and turns up to 4° over 7 to 11 seconds, back and forth, each on its own timing. They
sit on the page edges, away from the headline and the idea box, use the card colours of the
current theme, and are decoration only: `aria-hidden`, no pointer events, and still under
`prefers-reduced-motion`. Below 1180 px wide only the outermost tiles stay.

### Motion and access

- Short movements only: a 3-dot "Fixing" indicator, persona cards that lift 3 px on hover,
  the Preview re-fitting when the device changes. All movement stops under
  `prefers-reduced-motion`.
- A visible 3 px focus ring on every control; every icon button has an `aria-label`; the
  stepper, the bars and the ring have text equivalents.
- Below 1180 px wide, the rail hides, the two columns stack (app and report first), and
  persona cards go two per row.
## Requirements coverage

| Requirement | Where |
| --- | --- |
| 1 Enter an idea | Start screen; Project store; out-of-scope rule in the lead's instructions |
| 2 Bring your own key | Runtime settings panel, Gemini default; Security and privacy |
| 3 Acceptance checks | Check vocabulary; `set_checks`; `confirm_checks` step |
| 4 Write the app | `write_app`, `edit_app`; App validator; versions |
| 5 Isolated preview | Preview and harness |
| 6 Test in code | Tester; harness; report |
| 7 Fix in rounds | Next-step table; turn counter; budgets |
| 8 See what agents do | Activity log; team cards from the trace |
| 9 Versions, undo, download | Project data; page buttons |
| 10 Conforming and hosted | Agent network; site actions; Hosting; Stage 1 test |
| 11 Tests | Testing |

## Decisions and risks

| Decision or risk | Choice | Check |
| --- | --- | --- |
| Preview isolation | Opaque-origin `srcdoc` sandbox, scripts and forms only | Task 1: storage isolation, blocked `fetch`, endless loop. Fallback: separate preview origin |
| `localStorage` redefined in an opaque frame | The harness defines it before the App runs | Task 1 proves it in Chrome |
| An App faking its own results | Validator keeps it off the harness's port; harness keeps references from before the App runs | Accepted for this spec: the Developer is our own model, not an attacker |
| Free-tier rate limits | Flash-Lite default; resumable steps | Measure calls per Round in task 7 |
| Synthetic events differ from real input | Enter submits the field's form; type fires `input` and `change` | Fixture Apps with forms, Enter and checkboxes |
