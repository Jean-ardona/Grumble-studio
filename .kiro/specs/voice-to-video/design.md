# Design: voice to video

## Overview

The visitor brings a recording. Code transcribes it in the browser, with each word's time.
The Writer agent writes a Scene plan as data. Code validates it, draws it on a canvas in
time with the audio, and measures it. The Customer agent words what the Measurements
found, in character. Code decides approval and the next step. One Round runs per visitor
message, at most 3 per Project. The visitor exports the approved version as a video file.

The rules from `core-build-loop` stay:

- **Code decides, the AI explains.** Agents write scene plans and words. Code validates,
  draws, measures, approves and picks the next step.
- **Agents write data, never code.** Nothing an agent writes runs. The app sandbox, the
  harness and the App Tester go away.

The layout and visual design are already in the site (one dark theme, chat fixed on the
left of the Workspace, the stage on the right). This document covers what is missing.

## Architecture

```
Visitor's browser, page https://grumble-studio.vercel.app/
┌──────────────────────────────────────────────────────────────────────────────┐
│ UI (js/ui/*)   start · chat dock + quick actions · stage/player · review ·   │
│                before/after · versions · activity · export                   │
│      ▲ renders                                                               │
│ Project store (js/project-store.js) ←→ localStorage "grumble.project.v2"     │
│ Audio store   (js/audio-store.js)   ←→ IndexedDB "grumble" (the audio Blob)  │
│      ▲                                                                       │
│ Site actions (site-actions.js) ── Scene vocabulary (validate, plain lines)   │
│      ├── review_video ──► Measurements (js/measure.js) ── Layout             │
│ Transcriber (js/transcriber.js) ─► Web Worker: transformers.js + Whisper     │
│ Renderer (js/renderer.js): plan + transcript + t → one canvas frame          │
│ Exporter (js/exporter.js): canvas stream + audio → MediaRecorder → file      │
│ Runtime (runtime/, unchanged): studio_lead, writer, customer                 │
└──────────────────────────────────────────────────────────────────────────────┘
   model calls with the visitor's key: transcript text, brief, plans, measurements
   model download once: Whisper weights from Hugging Face (no key, no audio sent)
```

### Files

| Path | Role |
| --- | --- |
| `js/project-store.js` | Project, versions, reviews, log, Rounds, `next_step`. Rewritten from the app version, same rules for turns and Rounds |
| `js/audio-store.js` | Keeps the audio Blob in IndexedDB, so a reload keeps it |
| `js/transcriber.js`, `js/transcribe-worker.js` | Whisper in a Web Worker, word timestamps, progress events |
| `js/vendor/transformers/` | transformers.js and its ONNX Runtime WASM files, served by the site |
| `js/scene-vocabulary.js` | Validates a Scene plan; writes each scene as one plain line |
| `js/layout.js` | Turns a scene into boxes (position, size, font size, lines) for a frame size. Used by the Renderer and the Measurements, so both see the same layout |
| `js/renderer.js` | Draws one frame at time `t` on a 2D canvas |
| `js/measure.js` | The Measurements, from plan, transcript and layout |
| `js/exporter.js` | Records the canvas with the audio |
| `js/ui/*.js` | Start, chat dock, quick actions, stage and player, transcript editor, review, before/after, versions, activity |
| `grumble_studio.hocon` | The network |

Removed in task 1: `js/harness.js`, `js/preview-host.js`, `js/tester.js`, `js/ui/preview.js`,
`tests/fixtures/`, `tests/tester.check.mjs` and `tests/preview.check.mjs`. `js/check-vocabulary.js`
and `js/app-validator.js` (with their unit tests) stay until their last users are rewritten:
task 2 removes them from the Project store, and task 7 from the site actions, and the second
of the two deletes them. `spike/` and `prototype/` stay as history.

## Transcription

- **Model**: Whisper **base**, multilingual (English and French), the
  `onnx-community/whisper-base_timestamped` export, quantized, run by transformers.js
  with `return_timestamps: "word"`. The visitor's connection is fine, so base, which
  is about twice as accurate as tiny, is worth its size. If base is too slow on an
  ordinary laptop (over 1× real time on WASM), switch to tiny. That is one constant.
- **Where it runs**: a module Web Worker, so the page stays responsive. WebGPU when the
  browser has it, WASM otherwise.
- **Where it comes from**: transformers.js and the ONNX Runtime WASM files are copied into
  `js/vendor/transformers/` (no third-party script). The weights are fetched from Hugging
  Face once and kept in the browser's Cache Storage. The page shows "Downloading the speech
  model (N MB), once" with progress.
- **Input**: the audio decoded with `AudioContext.decodeAudioData`, mixed to mono,
  resampled to 16 kHz.
- **Output**: `words: [{i, text, start, end}]` in seconds, rounded to 0.01 s, with
  punctuation kept on the word. Words are numbered from 0. Empty words are dropped.
- **Language**: auto-detected; the visitor can force English or French before it runs.
- **Fallback, only if we hit a wall**: Groq's Whisper API with word timestamps. It sends
  the audio and needs a key, so it waits for the same key-rule change as ElevenLabs.

The visitor can correct a word's text in the transcript editor. Times never change.

**Measured in task 3** (headless Chrome 20 s English recording, Windows laptop, model cached):
WASM (q8): download 76 MB, 20 s from language detection to words, about 1× real time for a
clip under 30 s. That time is two fixed 30 s Whisper windows, so longer audio runs faster
than real time (a 3-minute clip is about 9 windows, so roughly 0.5×). Base stays. WebGPU
(fp32 encoder, q4 decoder) gave the same speed here and a 199 MB download, so on a machine
with a real GPU it may be worth less than it costs; revisit if the download is a problem
(the WebGPU `dtype` is one line in `js/transcribe-worker.js`; `device: "wasm"` skips it).
Word times on the sample were within a word of the speech. The French recording is still
to be checked by hand (no French voice on this machine).

Vendored: `transformers.min.js` (4.3.2, ONNX Runtime web inlined) and
`ort-wasm-simd-threaded.asyncify.{mjs,wasm}` (26 MB), in `js/vendor/transformers/`.
Language is detected by default; the Transcript card has a Language select (Detect,
English, French) used by "Transcribe again". The first run starts by itself when the
Project has audio and no words.

## Project data

One Project at a time, in `localStorage` under `grumble.project.v2`. The audio itself is
in IndexedDB under the Project's id; the Project keeps only its name, size and length.

```js
{
  schema: 2,
  id: "p_lz3k9q",
  brief: "A 40-second explainer for my bakery customers…",
  format: "vertical",              // or "horizontal"
  audio: { name: "my-voice.m4a", bytes: 812345, seconds: 41.2 },
  transcript: { language: "en", words: [{ i: 0, text: "Hello,", start: 0.42, end: 0.71 }, …] } | null,
  versions: [
    { n: 1, plan: { /* Scene plan */ }, summary: "First cut", by: "writer", round: 1, at: "…",
      review: { approved: false, failed: 4, total: 31, measurements: [ … ], complaints: [ … ] } | null }
  ],
  current: 1,
  roundsUsed: 1, roundLimit: 3, roundOpen: false, turn: 4, lastRoundTurn: 4,
  log: [ { at: "…", who: "writer", what: "Stored version 1: first cut", changed: ["versions"] } ]
}
```

The log keeps the last 200 entries, with no key, no audio and no transcript text beyond a
word or two. Texts that look like a key are replaced by `[removed]`, as today.

## The next step is decided in code

| `next_step` | When | The lead does |
| --- | --- | --- |
| `no_project` | No Project | Asks the visitor to bring audio on the start screen |
| `transcribe` | No transcript yet | Says the page is still finding the words, and stops |
| `write_scenes` | Transcript, no version | Asks `writer` to write the scenes |
| `review` | The current version has no review | Calls `website_review_video`, then asks `customer` to word it |
| `fix_scenes` | The last review has failures, Rounds remain, no Round ended in this turn | Asks `writer` to fix |
| `wait_for_visitor` | A Round ended in this turn | Reports and stops |
| `approved` | The last review has no failure | Says it is approved, and stops |
| `round_limit` | 3 Rounds used and failures remain | Lists what still fails, and stops |

A Round starts when the Writer stores a version in `write_scenes` or `fix_scenes`, and ends
when `review_video` stores the review. Turn numbers, "one Round per turn" and the
precedence (`approved`, `round_limit`, `wait_for_visitor`, `fix_scenes`) work as in
`core-build-loop`. There is no confirm step: the visitor already gave the brief and checked
the transcript. "Make the video" is the go-ahead.

The quick actions (`js/ui/actions.js`) map steps to buttons:

| Step | Buttons |
| --- | --- |
| `write_scenes` | **Make the video** |
| `review` | **Review it** |
| `fix_scenes`, `wait_for_visitor` | **Next round**, Change something |
| `approved` | **Export**, Change something |
| `round_limit` | **Export**, Change something |

"Change something" puts "I want to change: " in the box. A visitor wish ("bigger
subtitles") goes to the Writer as a fix, under the same Round rules.

## Scene vocabulary

The Writer cannot draw freely: it picks layouts and slots, and code lays them out. This
keeps elements inside the frame by construction, and gives the Measurements real boxes.

### A Scene plan

```json
{
  "palette": "grape",
  "subtitles": { "style": "karaoke", "position": "bottom", "size": "l" },
  "scenes": [
    { "id": "s1", "from": 0, "to": 11, "layout": "title",
      "background": "gradient",
      "elements": [
        { "kind": "text", "slot": "center", "text": "Order a custom cake", "size": "xl", "enter": "pop", "at": 2 },
        { "kind": "icon", "slot": "top", "icon": "cake", "enter": "fade", "at": 0 }
      ] },
    { "id": "s2", "from": 12, "to": 30, "layout": "list",
      "elements": [ { "kind": "list", "slot": "center", "items": ["Pick a size", "Choose a flavour", "Pay at pickup"], "reveal": [14, 20, 26] } ] }
  ]
}
```

- `from` and `to` are word indexes, inclusive. A scene shows from its first word's start
  (or 0 for the first scene) to the next scene's start (or the audio's end for the last).
- Scenes are in order, do not overlap, and together cover every word from 0 to the last.
- `at` and `reveal` are word indexes inside the scene: the element enters when that word
  starts.

### Fields

| Field | Values |
| --- | --- |
| `palette` | `grape`, `sunset`, `ocean`, `lime`, `mono`: five fixed colour sets, each with a background pair, an ink, an accent and a soft colour |
| `subtitles.style` | `karaoke` (the line shows, the current word lights up), `pop` (one word at a time), `line` (the whole line at once), `off` |
| `subtitles.position` | `top`, `middle`, `bottom` |
| `size` | `s`, `m`, `l`, `xl`, as a share of the frame height (2.5, 3.5, 5, 7 %) |
| `layout` | `title`, `keyword`, `list`, `number`, `quote`, `plain` |
| `background` | `solid`, `gradient`, `blobs` |
| `elements[].kind` | `text` (`text`), `keyword` (`text`, drawn large in the accent), `list` (`items` 2 to 5, `reveal`), `number` (`value` and optional `label`, counts up), `icon` (`icon`, from the site's 40 icons), `shape` (`shape`: `circle`, `ring`, `bar`, `blob`) |
| `elements[].slot` | `top`, `center`, `bottom`, `left`, `right` inside the safe area of the format |
| `elements[].enter` | `none`, `fade`, `pop`, `slide`, `type` |
| `elements[].color` | `ink`, `accent`, `soft` from the palette |

Limits: 1 to 40 scenes, 0 to 4 elements per scene, texts up to 60 characters, list items up
to 40, the whole plan under 32 KB. `validate(plan, transcript)` refuses with the path of
the first problem, such as `scenes[3].elements[0].at`: unknown value, missing or extra
field, word index outside the transcript or outside the scene, scenes out of order,
overlapping or leaving words uncovered, a duplicate id. `line(scene)` writes a scene as one
plain line for the chat and the page, such as: `s2 · words 12–30 · list "Pick a size",
"Choose a flavour", "Pay at pickup"`.

The 40 icons are inline SVG paths in `js/icons.js`, the same set the start screen uses.

## Layout and Renderer

- Frame sizes: vertical 1080 × 1920, horizontal 1920 × 1080. The player draws at a
  smaller size with the same layout, scaled.
- Safe area: vertical keeps 6 % margins on the sides, 10 % at the top and 22 % at the
  bottom free of non-subtitle elements; horizontal keeps 6 % all round.
- `layout(plan, transcript, sceneIndex, frame)` returns boxes for each element and the
  subtitle block: rectangle, font size, wrapped lines. Text wraps to the slot's width and
  shrinks one size step at most when it does not fit; if it still does not fit, the box
  overflows and the Measurements report it.
- `drawFrame(ctx, plan, transcript, t, frame)` draws background, elements and subtitles
  for time `t`. It is a pure function of its inputs: animations come from `t` and the word
  times, never from the clock or `Math.random`, so the same plan gives the same frames
  (requirement 5.2).
- Entrances last 0.35 s. `blobs` drift on a fixed path of `t`. `number` counts up over
  0.8 s.
- Fonts: Plus Jakarta Sans 800 and 600 from `fonts/`, loaded with `FontFace` before the
  first frame.
- The player uses the `<audio>` element as the clock: `requestAnimationFrame` reads
  `audio.currentTime` and draws. Play, pause, seek, and the current word under the frame.

## Measurements and review

`measure(plan, transcript, format)` steps through the plan at 10 frames per second and
through each word, using `layout`. Each Measurement has an `id`, a `kind`, a `time` (the
first second where it fails), `pass`, and `expected` and `seen` in plain words.

| Kind | Fails when |
| --- | --- |
| `subtitle_sync` | A word appears more than 0.3 s before it is said, or after it starts (`line` style shows the whole line early) |
| `reading_time` | A text other than subtitles stays on screen less than 0.6 s + 0.06 s per character |
| `text_size` | Subtitles under 4 % of the frame height, other text under 3 % |
| `contrast` | Text against its background under 4.5:1, or 3:1 for text over 5 % of the height |
| `safe_zone` | Vertical: an element in the top 10 %, the bottom 22 % (except subtitles above 14 %), or the right 14 % covered by the app buttons. The right zone counts between 35 % and 85 % of the height, where the buttons sit; bottom subtitles end 15 % above the frame's edge |
| `overflow` | A box leaves the frame or a text does not fit its slot |
| `overlap` | Two texts overlap on screen at the same time |
| `static` | More than 4 s with nothing entering, changing or lighting up |
| `silent_text` | Words are spoken for more than 1.5 s with no text on screen (subtitles off and no element) |

Per kind, the review keeps the first 5 failures and a count. `approved` is true when no
Measurement fails. Code decides it.

`measure` returns one Measurement per kind (nine), each with `count` and `failures`
(`{time, seen}`, the first 5). `Measure.review(measurements)` gives the
`{approved, failed, total, measurements}` the Project store keeps. Text widths come from
an estimate (0.58 em per character) unless the caller passes a measuring function. The
`sunset` palette's second background colour is the dark orange `#9A3412`, so its ink passes
4.5:1; its accent and soft colours, like `ocean`'s and `lime`'s, can still fail for small
text on a gradient, which is a real Measurement the Writer can fix.

The Customer words the review: one complaint per failed kind, at most 5, each naming the
Measurement id it is about. `save_complaints` refuses a complaint that names a passed or
unknown Measurement, so the Customer cannot invent one. If the Customer fails or the
model is down, the page shows the Measurements' own lines instead: the review still
stands.

The Customer's character: an impatient viewer who scrolls fast. Short, grumpy, funny,
never insulting, always quoting the time ("At 0:12 the subtitles run ahead of you.").
When the version is approved, one grudging sentence of praise.

## Agent network

Network `grumble_studio`, front agent `studio_lead`, model `gemini-3.5-flash-lite`,
`max_steps` 12. The Customer lives in the Studio's network for now; a partner site of its
own is a later option (the prototype's Gérard showed how).

| Agent | Tools | Job |
| --- | --- | --- |
| `studio_lead` | `website_get_project`, `website_review_video`, `writer`, `customer` | Follows `next_step`, delegates, reports in short plain words |
| `writer` | `website_get_project`, `website_get_transcript`, `website_get_plan`, `website_write_scenes`, `website_edit_scenes` | Writes the plan; fixes failures with small edits |
| `customer` | `website_get_review`, `website_save_complaints` | Words the review in character |

### Site actions

All local-only, none irreversible, `{ok: false, reason, field}` for bad input.

| Action | Effect | Input | Returns |
| --- | --- | --- | --- |
| `get_project` | read | none | Brief, format, audio length, word count, `next_step`, Round and limit, current version and its review summary (failed Measurements with time, expected, seen) |
| `get_transcript` | read | `from`, `to` (optional) | Words as compact lines `12 0:04.20 Pick`, up to 600 words |
| `get_plan` | read | none | The current version's plan, and each scene's plain line |
| `write_scenes` | write | `plan`, `summary` | `ok`, version, scene count; or the validator's first problem |
| `edit_scenes` | write | `scenes` (1 to 10 replacements by `id`), optional `palette`, `subtitles`, `summary` | Same as `write_scenes`, after applying them to the current plan |
| `review_video` | write | none | Approved, failed count, failures by kind with time, expected, seen. Stores the review |
| `get_review` | read | none | The current review's Measurements, for the Customer |
| `save_complaints` | write | `complaints`: up to 5 of `{measurement, text}` (text up to 200) | `ok`, or the first complaint that names a passed or unknown Measurement |

The transcript of 3 minutes is about 450 words, about 9 KB as compact lines, so it fits
in a tool result and in the 64 KB action limit.

### Budget per Round (estimate, measured in the live trial)

| Step | Calls |
| --- | --- |
| Lead: get_project, delegate to writer | 2 |
| Writer: get_project, get_transcript or get_plan, write or edit, answer | 4 |
| Lead: review_video, delegate to customer | 2 |
| Customer: get_review, save_complaints, answer | 3 |
| Lead: report | 1 |
| Total | about 12 of the runtime's 24 agent calls |

Twelve calls in under a minute is close to the free tier's 15 per minute. If the trial
hits 429, the lead's rule (report, continue on the next message) and the stored state make
it safe; the next fix would be to have the lead skip the Customer and let the page show
the Measurements.

## Before and after, versions, export

- **Before / after**: two canvases side by side, version 1 and the current version, drawn
  from the same `<audio>` clock, each with its complaint count and verdict stamp.
- **Versions**: a switch to show any version in the player, and "Make current", which the
  next Round starts from.
- **Export**: `canvas.captureStream(30)` and the audio routed through
  `AudioContext.createMediaElementSource` to a `MediaStreamDestination`, recorded by
  `MediaRecorder` at full size (1080 × 1920 or 1920 × 1080). The type is the first that
  `MediaRecorder.isTypeSupported` accepts of `video/mp4;codecs=avc1,mp4a.40.2`,
  `video/mp4`, `video/webm;codecs=vp9,opus`, `video/webm`. Export runs in real time (a
  1-minute video takes 1 minute), with progress and Cancel. The file is named
  `grumble-<brief words>-v<n>.mp4` or `.webm`, and the page says which format it made.
- **Delete**: a page button with confirmation removes the Project and its audio.

## Keys

The model key rule does not change. ElevenLabs comes in a later spec; there, a separate
"voice key", for ElevenLabs only, is the one key a Studio module may read, to call
ElevenLabs directly from the page. That spec updates `tech.md`.

## Error handling

| Situation | The visitor sees | State |
| --- | --- | --- |
| Audio cannot be decoded, too short or too long | Reason under the drop zone | Nothing stored |
| Model download fails | "Could not download the speech model", Try again | Audio kept |
| Transcription finds no words | "No speech found", Try again or another file | Audio kept |
| No key | Key needed in the chat and the drawer; transcription still works | `next_step` waits |
| Plan refused | Activity log entry with the reason | The Writer retries in the Round |
| Customer or provider fails after the review | The Measurements' own lines in the review card | Review stored |
| Provider 429 or timeout | The runtime's error and the lead's "send a message to continue" | `next_step` resumes |
| Export type unsupported | "This browser cannot export video. Try Chrome." | Nothing stored |
| Runtime does not boot | Notice in the chat; audio, transcript, player and export still work | Unchanged |

## Testing

Only what protects the submission (requirement 12):

| Layer | Where | What |
| --- | --- | --- |
| Units | `tests/*.test.mjs`, `node --test` | Scene vocabulary (each refusal once, a valid plan accepted, plain lines), layout (slots stay in the safe area), Measurements (one plan that fails each kind, one that passes all), Project store (`next_step` table, one Round per turn, Round limit, reload) |
| Network | `tests/agentified.test.mjs` | Actions registered and local-only, made-up values refused, network valid, prompt size under 16,000, one full Round on the scripted model from transcript to review |
| By hand | The browser | Transcription of an English and a French recording, the player, export to MP4, before/after |
| Stage 1 | `node conformance/check_site.mjs <hosted url>` | PASS |

## Requirements coverage

| Requirement | Where |
| --- | --- |
| 1 Bring the audio | Start screen; audio store |
| 2 Words and times | Transcription; transcript editor |
| 3 Your own key | Runtime settings; Keys |
| 4 Plan the scenes | Scene vocabulary; `write_scenes`, `edit_scenes` |
| 5 Draw and play | Layout and Renderer; player |
| 6 Review | Measurements and review; Customer |
| 7 Rounds | Next-step table; budget |
| 8 Buttons | Quick actions; chat dock |
| 9 Activity | Project log; trace |
| 10 Before/after, versions, export | Before and after, versions, export |
| 11 Conforming and hosted | Agent network; site actions; hosting as in `core-build-loop` |
| 12 Tests | Testing |
