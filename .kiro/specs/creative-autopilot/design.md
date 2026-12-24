# Design: creative autopilot

## Overview

One visitor request starts a **Job**. The page, not the visitor, keeps the Job going: it
wraps the runtime's `engine.runTurn` so that one visitor message runs as many runtime turns
as the Job needs, each turn being one Round as today. A second wrapper, around the model
client, retries busy providers and spaces calls after a 429. When the Job ends, code writes
the closing message from the store.

The Scene Vocabulary grows from a menu into parts the Writer composes: Paths, free
placement, keyframes, entrances, exits, loops, transitions, subtitle effects and custom
colours. One shared module, `js/motion.js`, computes where an element is at time `t`; the
Renderer draws from it and the Measurements measure from it.

The rules from `voice-to-video` hold: code decides, agents write data, nothing an agent
writes runs. The runtime in `runtime/` stays unchanged: both wrappers are set from
`site.js` after boot, as `countTurns` is today.

## Architecture

| Path | Role | New or changed |
| --- | --- | --- |
| `js/autopilot.js` | Runs a Job: loops runtime turns, stops, writes the closing message | New. Replaces `StudioMount.countTurns` |
| `js/model-pacer.js` | Retries and spaces model calls | New |
| `js/progress.js` | Turns trace events and the store into one plain progress line | New. Takes over from `js/ui/agent-trace.js`'s team lighting and adds phrases |
| `js/project-store.js` | Jobs, Wishes, Round limits per Job and per Project, `unmet` and `byWish` on versions | Changed |
| `js/path.js` | Parses Path data, flattens it, gives its length and bounding box | New |
| `js/motion.js` | Motion state of an element at `t`: offset, scale, rotation, opacity, drawn share | New |
| `js/scene-vocabulary.js` | Validates the new fields | Changed |
| `js/layout.js` | Free placement; Path and new shape boxes | Changed |
| `js/renderer.js` | Draws Motion, Paths, transitions, backgrounds, subtitle effects, custom palettes | Changed |
| `js/measure.js` | Measures moved boxes and opacity; adds `flash` | Changed |
| `js/ui/actions.js` | The step buttons go | Removed, with its import in `site.js` |
| `js/ui/work.js` | Progress line instead of the simulated phases; no Round chip | Changed |
| `js/ui/review.js` | "Ready" or "Ready, N notes"; wishes not done | Changed |
| `site-actions.js` | `save_wish`; `write_scenes` and `edit_scenes` take `unmet` and `byWish`; `get_project` returns the Job | Changed |
| `grumble_studio.hocon` | Lead, Writer instructions; new vocabulary rules | Changed |

## Jobs in the Project store

```js
project.job = {
  n: 2,                       // Job number in this Project
  wish: "Make the subtitles bigger and draw a mango",   // redacted, 1 to 500 characters
  rounds: 1,                  // Rounds run in this Job
  fromVersion: 3,             // the current version when the Job started
  open: true,                 // false once it ended
  ended: null | "approved" | "job_limit" | "by_wish" | "project_limit" | "stopped" | "provider"
}
project.roundsUsed             // all Rounds of the Project, as today
ProjectStore.JOB_ROUND_LIMIT = 3
ProjectStore.PROJECT_ROUND_LIMIT = 12
version.unmet = [{ wish: "a 3D mango", why: "no 3D in the vocabulary" }]   // 0 to 3
version.byWish = ["silent_text"]                                           // Measurement ids
```

- `create` opens Job 1 with the Brief as its Wish.
- `openJob(wish)` (action `save_wish`) closes any open Job as `stopped` and opens a new one
  from the current version. Refused without a version or transcript (the first Job is
  already open), or when the Project limit is reached.
- `addVersion` and `setReview` count Rounds per Job and per Project; "one Round per turn"
  and `lastRoundTurn` stay as they are.
- `endJob(reason)` is called by the Autopilot and by `setReview` when the Job's end rule
  holds. The table below is evaluated after each review.

### The next step, version 2

Evaluated in this order. New or changed rows are marked.

| `next_step` | When |
| --- | --- |
| `no_project` | No Project |
| `transcribe` | No transcript |
| `write_scenes` | No version |
| `review` | The current version has no review |
| `fix_scenes` (new rule) | The open Job has run 0 Rounds since its Wish: the Wish is applied even to an approved video |
| `approved` | No Measurement fails |
| `by_wish` (new) | Every failed Measurement is in the current version's `byWish` |
| `job_limit` (was `round_limit`) | The open Job has run 3 Rounds, or the Job is closed |
| `project_limit` (new) | 12 Rounds used in the Project |
| `wait_for_visitor` | A Round ended in this turn. The Autopilot treats it as "continue" |
| `fix_scenes` | Otherwise |

The visitor never sees these names. `STORE_STEPS` stays `write_scenes` and `fix_scenes`.

## The Autopilot

`Autopilot.install(engine, store, progress)` replaces `engine.runTurn` with:

```
runTurn(text, options):
  answer = original(text, options)                 # the visitor's message: one runtime turn
  if no open Job or next_step is not work: return answer       # a question, or nothing to do
  loop up to 8 more turns, while next_step is work and not stopped:
    wait for the model pacer to allow a turn
    store.beginTurn()
    try: original("Continue the job.", options)     # same stream token: the chat stays "working"
    catch provider error: tries += 1; if tries > 2: pause("provider"); break; wait 15 s, 45 s
    if nothing was stored in this turn: idle += 1; if idle == 2: endJob("stopped"); break
  answer.text = Autopilot.closing(store)            # code writes what the chat shows
  return answer
```

- "Work" steps: `write_scenes`, `review`, `fix_scenes`, `wait_for_visitor`. End steps:
  `approved`, `by_wish`, `job_limit`, `project_limit`. The Job is closed with that reason.
- `pause("provider")` writes the closing message but leaves the Job open, so the
  visitor's next message, whatever it says, runs the loop again from the stored step.
- Each inner turn calls `store.beginTurn()`, so "one Round per turn" holds and
  `wait_for_visitor` turns into `fix_scenes` on the next inner turn.
- The inner message "Continue the job." is not shown in the chat. The runtime keeps it in
  its history (bounded to 24 entries), which is what the lead needs.
- The returned `text` replaces the last inner answer, so the chat shows one closing message.
  The inner answers go to the Activity log.
- **Stop**: a Stop button on the progress line sets a flag read before each inner turn; the
  turn in flight finishes. The Job ends as `stopped`.
- **First Job**: when the transcript is stored, a key is saved and the Job has no version,
  the page sends "Make the video." through the chat, once. Without a key it waits for the
  key to be saved, then sends it.
- A message typed while a Job runs goes to the runtime's steering, as today. When steering
  is closed it stays in the box, and the input says "The team is finishing your video".

### Closing message

Written by `Autopilot.closing(store)` from the stored Job and the current version; no model.

| Job ended | Message |
| --- | --- |
| `approved` | "Your video is ready." + the version's summary + wishes not done |
| `by_wish`, `job_limit` | "Your video is ready. A few things could be better:" + up to 3 plain lines with their times, from the complaints or the Measurements' `seen` + wishes not done |
| `project_limit` | As `job_limit`, plus "This project used its 12 rounds. Start a new video to go on." |
| `provider` | "The AI provider is busy right now. Your work is saved: send any message to go on." |
| `stopped` | "Stopped. Version N is kept." |

Every message ends with what the visitor can do: "Export it, or tell me what to change."
A wish not done reads "I could not do: a 3D mango (no 3D in the studio yet)."

## The model pacer

`ModelPacer.install(engine)` wraps `engine.top.llm.chat` after boot.

- Retries on HTTP 429, 500, 502, 503, 504, a timeout or a network error. Waits 2, 5, 12, 30
  s, or the reply's `Retry-After` when shorter than 60 s. At most 4 retries per call.
- Never retries 400, 401, 403 or 404, a steered call or an aborted one.
- A wait never crosses the turn's 90 s deadline: when it would, the call fails, the turn
  ends, and the Autopilot's next inner turn continues from the stored step.
- After a 429 the pacer keeps at most 12 calls per rolling minute for 5 minutes. Without a
  429 it does not slow anything, so paid keys run at full speed.
- Every retry and wait: one trace note (`kind: "pacer"`, status and wait) and one log entry
  "The AI provider is busy (503). Trying again in 5 s." The progress line shows it.

## Progress line

`Progress` reads trace events and the store and gives one sentence. The table is the one
place to change the wording.

| Seen | Line |
| --- | --- |
| Writer runs, no version | Planning the scenes |
| `write_scenes`, `edit_scenes` called | Drawing the new version |
| `review_video` called | Checking the timing, the text sizes and the contrast |
| Customer runs | The Customer is watching |
| Writer runs, Job has a review with N failures | Fixing N things |
| Writer runs, Job has run 0 Rounds since a Wish | Working on your request |
| Pacer wait | The AI provider is busy, trying again in S s |

It shows in the stage panel, where the simulated phases were, and in `#live`. The Team rows
still light from the trace.

## The Scene Vocabulary, version 2

Every `voice-to-video` field stays valid. New fields are optional.

### Plan

| Field | Values |
| --- | --- |
| `palette` | A name as before, or `{bg: ["#RRGGBB", "#RRGGBB"], ink, accent, soft}` |
| `subtitles.style` | `karaoke`, `pop`, `line`, `off` as before, plus `word` (one word large, centred, for short clips) |
| `subtitles.effect` | `none`, `bounce`, `box` (a pill behind the lit word), `underline` |
| `subtitles.case` | `normal`, `upper` |
| `subtitles.color` | Colour of the lit word: `accent`, `ink`, `soft` |

### Scene

| Field | Values |
| --- | --- |
| `transition` | Into this scene: `cut`, `fade`, `slide`, `wipe`, `zoom`. 0.4 s |
| `background` | `solid`, `gradient`, `blobs` as before, plus `dots`, `rays`, `grid`, `waves` |
| `elements` | 0 to 8 (was 4) |

### Element

| Field | Values |
| --- | --- |
| `kind` | As before, plus `path` |
| `pos`, `w` | Instead of `slot`: the centre `{x, y}` in % of the frame (0 to 100), width `w` in % (5 to 100) |
| `enter` | As before, plus `draw`, `zoom`, `bounce`, `wipe` |
| `from` | For `slide` and `wipe`: `left`, `right`, `top`, `bottom` |
| `duration` | Entrance length, 0.2 to 2 s (default 0.35) |
| `ease` | `linear`, `in`, `out`, `inOut`, `back`, `elastic`, `bounce` (default `out`) |
| `exit`, `exitAt` | `none`, `fade`, `pop`, `slide`, `zoom`, `undraw`, at a word of the scene |
| `loop`, `speed` | `none`, `float`, `pulse`, `spin`, `sway`; `slow`, `normal`, `fast` |
| `keys` | Up to 8 of `{at, dt, x, y, scale, rotate, opacity, ease}`: at word `at` plus `dt` s (0 to 3), move by `x`, `y` (% of the frame, -100 to 100), `scale` (0.1 to 4), `rotate` (degrees, -720 to 720), `opacity` (0 to 1) |
| `stroke`, `fill`, `width` | For `path` and `icon`: colour names, `fill` may be `none`, `width` 1 to 12 |
| `d` | For `path`: SVG path data in a 100 × 100 box, up to 2,000 characters |
| `shape` | As before, plus `arrow`, `star`, `triangle`, `square`, `wave` |

Limits: plan under 48 KB (the action cap is 64 KB), at most 24 `path` elements per plan,
8 keyframes per element. `draw` and `undraw` work on `path`, `icon` and `shape`.

### Paths are data

`js/path.js` tokenises `d` itself: the commands `M L H V C S Q T A Z` (upper and lower
case), numbers, spaces and commas. Anything else is refused with the character's position.
It flattens curves into points (0.5 unit tolerance) for the length, the bounding box and the
`draw` share. The Renderer builds a `Path2D` from the parsed commands it re-serialises, so the
canvas never receives text the parser did not accept. A Path draws and fills; it cannot
load, link or run anything.

### Motion

`Motion.state(element, scene, transcript, t)` returns `{dx, dy, scale, rotate, opacity,
drawn, visible}`. It combines, in order: the entrance (0 to 1 over `duration` with `ease`),
the keyframes (each eased from the previous value), the loop (a sine of `t`, small: float
±1.5 % of the frame, pulse ±6 % scale, spin one turn per 4 s at normal speed, sway ±6°), and
the exit. It is a pure function of its inputs. Easings are closed formulas, no state.

The Renderer applies the state as a canvas transform around the element's box centre, with
`globalAlpha` for opacity and `setLineDash` with the Path length for `drawn`. Transitions
draw the previous scene's last frame and the new one with an eased mask, alpha or offset.

## Measurements with Motion

- `measure` samples at 10 frames per second as today. For each element it takes the box
  from `Layout`, applies `Motion.state` (offset, scale, the bounding box of the rotation) and
  uses that box for `overflow`, `safe_zone` and `overlap`.
- An element under 30 % opacity counts as not on screen for `reading_time`, `overlap`,
  `silent_text` and `static`. A loop counts as "changing" for `static`.
- `contrast` uses the custom palette's colours the same way as the named ones.
- `flash` (new, 10 kinds in all): sampled at 30 per second, an element whose `visible`
  flips more than 3 times inside any one second fails, with the time of the first flip.

## Agent network changes

- **Lead**: on a request that asks for a change, call `website_save_wish` with the
  visitor's words, then follow `next_step`. On `wait_for_visitor`, answer in one line and
  stop: the page continues. On end steps, answer in one line: the page writes the closing
  message. On a question, answer from `website_get_project` as today.
- **Writer**: read the Job's Wish in `get_project` every Round. Follow the Wish, then the
  Measurements; never undo the Wish to pass one. Fill `unmet` for wishes the vocabulary
  cannot do, `byWish` for failures the Wish causes. Prefer the 40 icons and simple Paths
  (under 20 commands) over detailed drawings: a small model draws simple shapes well.
- **Rules size**: `scene_rules` gets the new fields in short form and two examples (a Path
  that draws itself, an element with keyframes). The full field list is in the tool's JSON
  schema. Each model call stays under 16,000 characters (network test).

### New and changed actions

| Action | Change |
| --- | --- |
| `save_wish` (new, write) | `wish`: 1 to 500 characters. Opens a Job. Returns the Job number and `next_step` |
| `get_project` | Adds `job: {n, wish, rounds, limit}`; drops `round` and `roundLimit` |
| `write_scenes`, `edit_scenes` | Accept optional `unmet` (up to 3 of `{wish, why}`, 120 characters each) and `byWish` (Measurement ids that failed in the last review) |
| `get_review` | Adds each failure's `byWish` flag, so the Customer can grumble kindly about a chosen style |

## Budget

A Job of 3 Rounds is about 4 runtime turns and 40 to 50 model calls. On a paid key it takes
1 to 2 minutes. On Gemini's free tier (15 calls per minute) the pacer spaces it to about 4
minutes once a 429 has been seen. The progress line and Stop keep the visitor informed. The
live trial measures it.

## Error handling

| Situation | The visitor sees | State |
| --- | --- | --- |
| Provider busy, retries succeed | Progress line: "The AI provider is busy, trying again in 5 s" | Unchanged |
| Provider busy, retries fail | Closing message `provider` | Job open; next message continues it |
| Plan refused 3 times in a Round | Nothing special; the next inner turn retries | Log entry with the reason |
| Two inner turns store nothing | Closing message `stopped`, with the last log reason | Job closed |
| Path data refused | Nothing; the Writer fixes it in the Round | Log entry |
| No key at the first Job | The key card, then the Job starts after Save | Job waiting |

## Testing

| Layer | Where | What |
| --- | --- | --- |
| Units | `tests/project-store.test.mjs` | Jobs: open, rounds per Job and per Project, the step table version 2, `byWish` ending |
| Units | `tests/model-pacer.test.mjs` | Retries 503 then succeeds; no retry on 401; Retry-After; pacing after 429; abort |
| Units | `tests/autopilot.test.mjs` | Fake engine and store: approved after two Rounds in one message; Job limit; provider stop and continue; a question starts no Job; Stop; closing messages |
| Units | `tests/path.test.mjs`, `tests/scene-vocabulary.test.mjs` | Path parser refusals and length; each new field refused once; v1 plans still valid |
| Units | `tests/motion.test.mjs`, `tests/measure.test.mjs` | Motion state at given times; moved boxes measured; `flash` |
| Network | `tests/agentified.test.mjs` | One visitor message on the scripted model runs a full Job to approval and ends with the closing message; prompt under 16,000 |
| By hand | Browser, then the live trial | Drawing quality, smoothness, the request "no subtitles, objects that draw themselves" |
