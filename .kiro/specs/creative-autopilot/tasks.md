# Tasks: creative autopilot

Each task ends with something that runs. Work in order: tasks 1 to 5 make the autopilot
usable with today's vocabulary; tasks 6 to 9 add the new vocabulary. The site is in
`site/studio/`; commands run from `Grumble-studio/`. Few credits: no tests beyond those a
task names.

After this spec, `voice-to-video` resumes at task 10 (check by hand), then 12 and 13. Its
task 11 (live trial) is replaced by task 10 here.

- [x] 1. Steering
  - Update `.kiro/steering/product.md` (no step buttons, one request gives a finished
    video, the Writer composes animation) and `tech.md` ("one round per message" becomes
    "one Round per runtime turn, several turns per Job"; the two page-level wrappers).
  - _Requirements: 1.3, 1.4_

- [x] 2. Jobs in the Project store
  - `project.job`, `openJob`, `endJob`, Round limits per Job (3) and per Project (12),
    `unmet` and `byWish` on versions, the step table version 2. A stored v2 Project without
    a Job opens Job 1 on load.
  - Unit tests in `tests/project-store.test.mjs` for each new row and limit.
  - _Requirements: 1.2, 1.3, 1.7, 4.3, 4.5_

- [x] 3. Model pacer
  - `js/model-pacer.js`, installed in `site.js` after boot. Trace notes and log entries.
  - `tests/model-pacer.test.mjs`: 503 then success, 401 not retried, Retry-After, pacing
    after 429, abort.
  - _Requirements: 3.1, 3.2, 3.3, 3.5_

- [ ] 4. Autopilot and the network
  - `js/autopilot.js` replaces `countTurns`; closing messages; Stop; the first Job starts by
    itself after the transcript (and after the key is saved).
  - Action `save_wish`; `get_project` returns the Job; `write_scenes` and `edit_scenes`
    take `unmet` and `byWish`. Lead and Writer instructions; rebuild the network.
  - `tests/autopilot.test.mjs` (fake engine). `tests/agentified.test.mjs`: one visitor
    message runs a full Job to approval on the scripted model.
  - _Requirements: 1.1 to 1.8, 3.4, 4.1 to 4.4_

- [ ] 5. Workspace without step buttons
  - Remove `js/ui/actions.js` and its use. Progress line (`js/progress.js`) in the stage
    and `#live`, with Stop. No Round chip. Review card: "Ready" or "Ready, N notes", wishes
    not done, failures from the Wish marked "as you asked".
  - By hand: one request on the real page ends with one closing message and no button to
    push.
  - _Requirements: 1.4, 1.6, 2.1, 2.2, 2.3_

- [ ] 6. Paths and the vocabulary version 2
  - `js/path.js`. New fields in `js/scene-vocabulary.js`, v1 plans still valid, plan limit
    48 KB, the action schemas.
  - `tests/path.test.mjs`; one refusal per new field in `tests/scene-vocabulary.test.mjs`.
  - _Requirements: 5.1, 5.2, 5.3_

- [ ] 7. Motion and drawing
  - `js/motion.js`. Layout: free placement and the new shapes. Renderer: Motion, draw and
    undraw, exits, loops, keyframes, transitions, backgrounds, subtitle effects and case,
    custom palettes.
  - `tests/motion.test.mjs` (state at given times; same inputs give the same state). By
    hand: a plan using every new field plays smoothly in the player and the export.
  - _Requirements: 5.2, 5.4_

- [ ] 8. Measurements with Motion
  - Moved and faded boxes; loops count as change; custom palette contrast; `flash`.
  - `tests/measure.test.mjs`: a moving element leaving the frame fails `overflow`; a faded
    one does not count for `overlap`; a blinking one fails `flash`.
  - _Requirements: 6.1, 6.2, 6.3_

- [ ] 9. The Writer's new rules
  - `scene_rules` with the new fields in short form and two examples; prompt size under
    16,000 per call (network test).
  - _Requirements: 4.1, 4.2, 5.2_

- [ ] 10. Live trial on Gemini (with the user)
  - Three requests, the user's key, including "no subtitles, objects that draw themselves,
    smooth animation". Count calls and time per Job from the trace, check the pacer on the
    free tier, tune the instructions. Record the result in `design.md` "Budget".
  - _Requirements: 1.3, 3.1, 4.2_
