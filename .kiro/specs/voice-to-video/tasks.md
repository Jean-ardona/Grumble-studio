# Tasks: voice to video

Each task ends with something that runs. Work in order. The site is in `site/studio/`;
commands run from `Grumble-studio/`; `SKILL` means `../agentic-web-main/skills/agentify-website`.
Few credits: no tests beyond those a task names.

**Paused after task 10 for `creative-autopilot`**, which replaces requirements 4.2, 7.1, 7.3 to 7.6,
8.1 and 8.2 (no step buttons, Jobs, a richer vocabulary). Do that spec's tasks, then come back
here for task 10's check by hand, 12 and 13. Task 11 is replaced by that spec's task 10.

- [x] 1. Clear out the app builder
  - Delete the files listed under "Removed in task 1" in `design.md`, and their tests. The
    check vocabulary and the app validator stay until tasks 2 and 7 remove their last users.
  - Update `.kiro/steering/product.md` and `tech.md` for the video product (keep the
    hosting, runtime and key rules).
  - `node --test site/studio/tests/` passes with what is left; the page still loads.
  - _Requirements: 11.3_

- [x] 2. Project store v2 and audio store
  - Rewrite `js/project-store.js` for the Project in design "Project data": brief, format,
    audio meta, transcript, versions with reviews, Rounds, turns, log, and the `next_step`
    table. Write `js/audio-store.js` (IndexedDB).
  - Unit tests: every `next_step` row, one Round per turn, the Round limit, making an
    earlier version current, reload keeps the Project, no key-like text is stored.
  - The store no longer imports the check vocabulary or the app validator.
  - Wire the start screen: "Make my video" creates the Project and stores the audio; a
    reload brings the audio back.
  - _Requirements: 1.5, 1.6, 7.3, 7.4, 7.6, 7.7, 10.1, 10.3, 10.6_

- [x] 3. Transcription in the browser
  - Vendor transformers.js and its WASM files into `js/vendor/transformers/`. Write
    `js/transcriber.js` and `js/transcribe-worker.js` (Whisper base, word timestamps,
    WebGPU or WASM, progress).
  - On the Workspace: model download progress, transcription progress, then the transcript
    with each word clickable to play from its time, and editable text.
  - By hand: an English and a French recording of about 30 s. Note the speed and the model
    size in `design.md`. If base is too slow, switch to tiny.
  - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6_

- [x] 4. Scene vocabulary
  - Write `js/scene-vocabulary.js` and `js/icons.js` as in design "Scene vocabulary":
    `validate(plan, transcript)` with the first problem's path, and `line(scene)`.
  - Unit tests: a valid plan accepted; each refusal reached once; plain lines.
  - _Requirements: 4.2, 4.3_

- [x] 5. Layout, Renderer and player
  - Write `js/layout.js` and `js/renderer.js` as in design "Layout and Renderer", and the
    player on the stage: play, pause, seek, current word, vertical and horizontal.
  - The stage shows the simulated build while the team works and the player once a version
    exists.
  - Unit test: every slot of every format stays inside the frame for short texts.
  - By hand: a hand-written plan over a real recording looks right in both formats.
  - _Requirements: 5.1, 5.2, 5.3, 5.4_

- [x] 6. Measurements
  - Write `js/measure.js` with every kind in design "Measurements and review".
  - Unit tests: for each kind, one plan that fails it with the right time; one plan that
    passes them all.
  - _Requirements: 6.1, 6.3, 6.5_

- [x] 7. Site actions
  - Replace the actions in `site-actions.js` with the eight in design "Site actions", list
    them in `actions.agentTools`, as thin wrappers over tasks 2, 4 and 6. Delete
    `js/check-vocabulary.js`, `js/app-validator.js` and their unit tests.
  - Update `tests/agentified.test.mjs`: all registered and local-only; the Stage 1
    check's made-up values refused without change; `edit_scenes` refuses an unknown id;
    `save_complaints` refuses a passed Measurement.
  - _Requirements: 4.3, 4.4, 4.5, 6.2, 6.5, 11.4_

- [x] 8. Agent network
  - Rewrite `grumble_studio.hocon`: `studio_lead`, `writer` and `customer`, their tools,
    the shared rules, the Writer's short vocabulary, the Customer's character. Each agent
    under 5,000 characters. The lead reports only what tool results say (fix the false
    "I added…" seen in the app builder), keeps answers short and does not repeat what the
    page shows.
  - Build with no error. Tests: network valid; under 16,000 characters per call; one full
    Round on the scripted model, from transcript to review, ending at `wait_for_visitor`.
  - _Requirements: 4.1, 6.2, 7.1, 7.2, 7.7, 11.1, 11.3_

- [x] 9. Workspace with real data
  - Quick actions from the new step table; team rows lit from the trace (which agent
    runs now); each chat message labelled with its agent; the review card (verdict stamp,
    complaints, Measurement behind each, "jump to 0:12"); Round chip; Activity log, newest
    first.
  - _Requirements: 6.4, 7.5, 8.1, 8.2, 8.3, 8.4, 8.5, 9.1, 9.2, 9.3_

- [ ] 10. Before and after, versions, export, delete
  - Before/after side by side on one clock; version switch and "Make current"; Export to
    MP4 or WebM with progress and Cancel; Delete with confirmation.
  - By hand: export a 30 s video in each format and open it in a video player.
  - _Requirements: 10.1, 10.2, 10.3, 10.4, 10.5, 10.6_

- [ ] 11. Live trial on Gemini (with the user)
  - Three recordings, the user's key. Count calls and time per Round from the trace,
    check against the free tier, tune instructions until a Round fits one message. Record
    the result in `design.md` "Budget per Round".
  - _Requirements: 7.1, 7.6_

- [ ] 12. Host on Vercel and pass Stage 1
  - Deploy `site/studio/` (check `vercel.json` headers; the Whisper download needs no
    header change). Run `node conformance/check_site.mjs https://<project>.vercel.app/`
    until `Result: PASS`; fix the site, not the check. Update `site/studio/README.md`.
  - _Requirements: 11.2, 11.5, 11.6_

- [ ] 13. Checkpoint
  - Node tests pass, the build is clean, Stage 1 passes on the hosted URL. Review the
    requirements one by one with the user, then decide on ElevenLabs.
