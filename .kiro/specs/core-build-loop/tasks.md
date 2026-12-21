# Tasks: core build loop

Each task ends with something that runs and is checked. Work in order: later tasks build on
earlier ones. The site lives in `Grumble-studio/site/studio/`. Commands run from `Grumble-studio/`
unless a task says otherwise; `SKILL` means `../agentic-web-main/skills/agentify-website`.

- [x] 1. Prove the Preview's isolation in Chrome (spike)
  - Build a throwaway page with an `<iframe sandbox="allow-scripts allow-forms" srcdoc>` that
    injects the CSP meta and a minimal harness, as in design "Preview and harness".
  - In headless Chrome, check that: the App cannot read the parent's `localStorage` or
    cookies; the harness's in-memory `localStorage` works for the App; `fetch` and an
    `<img src="https://…">` are blocked and reported as `securitypolicyviolation`; a
    `MessageChannel` port reaches the harness and the App cannot read the init message;
    clicks still land correctly in a frame scaled with `transform`.
  - Load an App with `while (true) {}` and check whether the Studio's page still responds
    and can remove the frame. If it freezes, switch the design to the separate preview
    origin before task 6, and note the decision in `design.md`.
  - _Requirements: 5.2, 5.3, 6.5_

- [x] 2. Scaffold the hosted site
  - Create `site/studio/` with `index.html`, `styles.css` (tokens from design "Visual
    design"), `fonts/` with the OFL files, `site.js`, `site-actions.js` (empty registry),
    `agent-manifest.json` (Gemini router and `byok_router`, `allowed_peers: []`, closed peer
    policy, `actions.agentTools` empty for now), `links.json`, `vercel.json` and
    `grumble_studio.hocon` with a placeholder front agent.
  - Copy `SKILL/runtime/` unchanged into `site/studio/runtime/`.
  - Run `node SKILL/scripts/build_network.mjs site/studio/grumble_studio.hocon --manifest site/studio/agent-manifest.json` with no errors, and serve the site with `serve_site.mjs`.
  - _Requirements: 10.1, 10.2, 10.3_

- [x] 3. Check vocabulary
  - Write `js/check-vocabulary.js`: validate hooks and checks (every refusal in design
    "Check vocabulary", with the path of the first problem) and turn a check into one plain
    line.
  - Unit tests: every step and expectation type accepted, each refusal reached once, 3 and 8
    checks accepted, 2 and 9 refused, plain lines for a few checks.
  - _Requirements: 3.1, 3.2_

- [x] 4. App validator
  - Write `js/app-validator.js` with every rule in design "App validator", each refusal with
    a reason the Developer can act on.
  - Unit tests: one App per refusal; an App of exactly 61,440 bytes accepted and one byte
    more refused; a clean App accepted.
  - _Requirements: 4.2, 4.3_

- [x] 5. Project store
  - Write `js/project-store.js`: the Project shape, save and load under
    `grumble.project.v1`, versions, the log (last 200 entries), `next_step` from the table in
    design "The next step is decided in code", turn numbers, and the one-Round-per-turn rule.
  - Unit tests: every `next_step` row; a Round cannot start in the turn where one ended;
    `confirm` only works in `confirm_checks`; the round limit; making an earlier version
    current; reload keeps the Project; nothing stored contains a key-like string.
  - _Requirements: 3.3, 3.5, 7.1, 7.3, 7.4, 7.6, 7.7, 9.1, 9.4, 9.5_

- [x] 6. Preview host, harness and device frames
  - Write `js/harness.js` and `js/preview-host.js` from task 1's spike: srcdoc with the CSP
    and harness, the in-memory storage, the port protocol, error and violation reports, the
    seeded `Math.random` and fixed clock for test frames.
  - Build the visible Preview with the desktop (1280 × 760, browser bar) and phone
    (390 × 844, bezel, status bar, island, home bar) frames, scaled to fit with the size and
    scale label, as in the mockup. Saved App data goes to `previewData`.
  - Show uncaught App errors under the Preview.
  - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5_

- [x] 7. Tester
  - Write `js/tester.js`: health checks H1 to H5, one fresh off-screen frame per Acceptance
    check, the 5 s timeout, the report shape from design "Tester".
  - Fixture Apps in `tests/fixtures/`: a good to-do App, and broken ones (throws, fetches,
    scrolls sideways at 390 px, misses a hook, forgets to save, endless loop).
  - Chrome tests: each health check and each vocabulary type pass on the good App and fail on
    the matching broken one; two runs give the same report; one check's saved data never
    reaches the next.
  - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 11.2_

- [x] 8. Site actions
  - Register `get_project`, `set_checks`, `get_app`, `write_app`, `edit_app` and `run_tests`
    in `site-actions.js`, as thin wrappers over tasks 3 to 7, with the schemas in design
    "Site actions" and `{ok: false, reason, field}` for every bad input. List them in
    `actions.agentTools`.
  - Copy `SKILL/templates/tests/` into `site/studio/tests/`, fill in the TODOs, and add
    tests: every action registered and local-only; each action called with the Stage 1
    check's made-up values (`Stage 1 check`, `https://example.invalid/`) returns `ok: false`
    and never throws; `edit_app` refuses a `find` that matches 0 or 2 times and changes
    nothing.
  - _Requirements: 3.2, 4.2, 4.3, 4.4, 6.1, 10.5, 11.1_

- [ ] 9. Agent network
  - Write `grumble_studio.hocon`: `studio_lead`, `product_manager` and `developer`, their
    tools, `gemini-3.5-flash-lite`, `max_steps` 12, and the shared rules (`grounding_rules`,
    `flow_rules`, `app_rules`, `checks_rules`), each agent under 5,000 characters. The lead's
    rules cover out-of-scope ideas, one Round per message, and reporting a provider error.
  - Build with no errors or warnings, or say why a warning stays.
  - Tests: network valid; prompt and tool definitions under 16,000 characters per call; one
    full Round on the scripted model from idea to Test report, ending at `wait_for_visitor`.
  - _Requirements: 1.3, 3.1, 3.4, 4.1, 4.5, 7.1, 7.2, 10.4, 11.1_

- [ ] 10. Page layout from the mockup
  - Build the Start screen and the Workspace from `design/mockup.html` with real data from
    the Project store: idea composer with counter and example ideas, confirm before replacing
    a Project, persona cards, the floating icons, icon rail, page head with stepper and round,
    Preview card, Test report table, Checks passing bars, team rows, and the empty state for
    Customer mood and the grumble card.
  - Light and dark themes from the tokens, following the system by default, with the theme
    button and no flash on load. Check every screen in both themes.
  - Mount the runtime: chat in the floating composer, settings behind the model pill, its
    controls keeping `#ns-key`, `#ns-input` and `#ns-send`, restyled through `--ns-*` and
    overrides under `#agent-app`. A "key needed" state links to the Gemini key page.
  - The page keeps working, and says so, when the runtime does not boot.
  - _Requirements: 1.1, 1.2, 1.4, 1.5, 2.1, 2.2, 2.4, 2.5, 3.3, 6.7, 7.5, 10.7_

- [ ] 11. Activity, versions and download
  - Feed the team rows and the Activity log from the Project store and `engine.trace`
    events: who, what, when and which Project data changed; never the key or the App HTML.
  - Version switch, "make current", download the current App as one HTML file, and delete
    the Project (with a confirmation).
  - _Requirements: 8.1, 8.2, 8.3, 9.2, 9.3, 9.4_

- [ ] 12. End-to-end check in Chrome
  - Extend `prototype/run_check.mjs` into `site/studio/tests/e2e.mjs`: serve the site, run
    one Round on the mock model, and check the Preview's isolation (no access to the Studio's
    `localStorage`, `fetch` blocked and reported) and that a report is shown.
  - _Requirements: 11.3_

- [ ] 13. Live trial on Gemini (with the user)
  - The user runs three example ideas with their own key. Count model calls per Round and
    time per Round from the trace, check them against the free tier (about 15 per minute),
    and tune instructions and schemas until a Round fits in one message.
  - Record what changed in `design.md` "Model and budgets".
  - _Requirements: 7.1, 7.6_

- [ ] 14. Host on Vercel and pass Stage 1
  - With the user: create the Vercel project with `site/studio/` as its root, deploy, and
    check the headers with `check_partner.mjs` on the network URL.
  - Run `node conformance/check_site.mjs https://<project>.vercel.app/` from the challenge
    repository until it ends with `Result: PASS`; fix the site, not the check.
  - Update `site/studio/README.md`: what it does, how to run it locally, the network URL,
    the files, and where the visitor's data goes.
  - _Requirements: 10.2, 10.6_

- [ ] 15. Checkpoint
  - All Node tests, Tester tests and the end-to-end check pass; the build passes `--check`;
    Stage 1 passes on the hosted URL. Review the spec's requirements one by one with the user
    before starting the customer panel spec.
