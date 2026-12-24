# Requirements: creative autopilot

## Introduction

The first live run of `voice-to-video` showed two problems.

- **The visitor drives the machine.** After each Round the page stops, says "Version 1,
  Round 1 of 3. The video is not approved", and waits for a click on "Next round". A
  provider error (HTTP 503) also stops the work until the visitor sends another message.
  For a visitor this reads as a failure, not as a product.
- **The visitor cannot ask for what they imagine.** The Scene Vocabulary is a short menu
  (6 layouts, 5 entrances, 4 shapes). A request such as "no subtitles, objects that draw
  themselves, smooth animation" cannot be done, whatever the model.

This spec changes both. The visitor says what they want, once, and gets a finished video.
The rounds still run, inside, without asking. And the Writer composes its own animation as
data: free shapes, strokes that draw themselves, keyframes with easing, loops, exits and
scene transitions. Nothing an agent writes runs as code, so the Measurements and the
Customer still work.

What stays from `voice-to-video`: the audio, transcription, key, player, Measurements,
Customer, review, versions, before and after, export and hosting requirements. This spec
replaces these criteria of `voice-to-video`:

| `voice-to-video` | Replaced by |
| --- | --- |
| 4.2 (the vocabulary's content) | Requirement 5 |
| 7.1, 7.3, 7.4, 7.5, 7.6 (one Round per message, Round shown, continue on next message) | Requirements 1, 2 and 3 |
| 8.1, 8.2 (step buttons) | Requirement 1.4 |

## Glossary

The glossary of `voice-to-video` applies, plus:

- **Job**: all the work one visitor request causes: writing or fixing, measuring,
  reviewing, as many Rounds as needed up to the Job's limit.
- **Wish**: what the visitor asked for in their own words, such as "bigger subtitles" or "a
  mango that draws itself". The first Job's wish is the Brief.
- **Motion**: how an element moves over time: entrance, exit, loop and keyframes.
- **Path**: a free shape the Writer writes as SVG path data, which code parses and draws.
  It is data: it is never run.

## Requirement 1: One request, one finished video

**User story:** As a visitor, I want to say what I want once and get my video, so that I
never have to push the team step by step.

### Acceptance criteria

1. WHEN the transcript of a new Project is ready and a model key is saved, THE Studio SHALL
   start the first Job by itself, with the Brief as its Wish.
2. WHEN the visitor sends a request that asks for a change, THE Studio SHALL start a Job
   for that Wish, from the current version.
3. DURING a Job, THE Studio SHALL run Rounds one after the other without asking the
   visitor, until the version is approved, or the Job reaches 3 Rounds, or the only
   failures left come from the visitor's own Wish.
4. THE Studio SHALL NOT show buttons that move the work forward step by step, such as
   "Make the video", "Review it" or "Next round". Export, Delete and the chat stay.
5. WHEN a Job ends, THE Studio SHALL post one message, written by code from what is stored:
   that the video is ready, what changed, and, in plain words with their times, what could
   still be better and which wishes could not be done and why.
6. THE Studio SHALL let the visitor stop a running Job. The work done so far is kept.
7. THE Studio SHALL run at most 12 Rounds per Project, to bound the visitor's model costs,
   and SHALL say so when it is reached.
8. WHEN the visitor asks a question that is not a change, such as "why is the text green?",
   THE Studio SHALL answer it and SHALL NOT start a Job.

## Requirement 2: Plain progress, no jargon

**User story:** As a visitor, I want to know what the team is doing while I wait, in words
I understand.

### Acceptance criteria

1. WHILE a Job runs, THE Studio SHALL show one line of progress in plain words, from the
   trace and the stored data, such as "Planning the scenes", "Checking the timing and the
   text sizes", "Fixing 3 things", or "The AI provider is busy, trying again in 15 s".
2. THE Studio SHALL NOT show the visitor Round numbers, step names, Measurement ids or the
   word "approved" in the chat or the header. The Review card and the Activity log may show
   Measurement ids as details.
3. THE Review card SHALL show the verdict as "Ready" when no Measurement fails, and as
   "Ready, N notes" otherwise.

## Requirement 3: Provider errors are handled for the visitor

**User story:** As a visitor, I want a busy AI provider not to stop my video, so that I
do not have to retry by hand.

### Acceptance criteria

1. WHEN a model call fails with HTTP 429, 500, 502, 503 or 504, a timeout or a network
   error, THE Studio SHALL retry it after a wait that grows with each try, and SHALL use the
   provider's Retry-After when it gives one.
2. AFTER a provider has answered 429, THE Studio SHALL space the model calls so they stay
   under that provider's rate for a while.
3. THE Studio SHALL NOT retry a call refused for a bad key, a bad request or a missing
   model (HTTP 400, 401, 403, 404).
4. WHEN retries do not succeed within the Job, THE Studio SHALL stop the Job, keep
   everything stored, say in one sentence that the provider is busy, and continue the same
   Job on the visitor's next message.
5. THE retries and waits SHALL appear in the Activity log, and SHALL NOT contain the key.

## Requirement 4: Ask for anything, get it or a straight answer

**User story:** As a visitor, I want the team to follow my creative wishes, so that the
video looks like I imagined.

### Acceptance criteria

1. THE Writer SHALL follow the visitor's Wish first and the Measurements second. It SHALL
   NOT undo a visitor's Wish to pass a Measurement.
2. WHEN a Wish cannot be done with the Scene Vocabulary, THE Writer SHALL do the nearest
   thing it can and SHALL record the Wish as not done, with a short reason, on the version.
3. THE Writer SHALL record which failed Measurements come from the visitor's Wish, such as
   `silent_text` after "no subtitles". WHEN every failure left comes from the Wish, THE Job
   SHALL end, and the closing message SHALL say so, such as "As you asked, there are no
   subtitles, so from 0:04 to 0:09 the screen has no text."
4. THE Studio SHALL NOT mark such a Measurement as passed: it still fails, and the Review
   card shows it.
5. THE Wish SHALL be stored with the Job, redacted like other texts, so every Round of the
   Job reads it.

## Requirement 5: A Scene Vocabulary the Writer composes with

**User story:** As a visitor, I want smooth, varied animation, drawn shapes and the
subtitles I choose, so that my video does not look like a template.

### Acceptance criteria

1. THE Scene Vocabulary SHALL keep every `voice-to-video` field, so stored plans stay valid.
2. THE Scene Vocabulary SHALL add, at least:
   - free shapes as Paths, and icons, that can draw themselves stroke by stroke, then fill;
   - free placement anywhere in the frame, in addition to the slots;
   - keyframes for position, scale, rotation and opacity, at a word or a time, with
     easing;
   - entrances (including draw, zoom, bounce, wipe), exits, and gentle loops (float, pulse,
     spin, sway), with a duration and an easing;
   - transitions between scenes;
   - subtitle choices: none, the line with the current word lit, one word at a time, with
     effects (bounce, box, underline) and letter case;
   - custom colours, in addition to the five palettes, and more backgrounds.
3. THE Studio SHALL validate every new field in code, refuse unknown values with the first
   problem's path, and parse Path data itself: only path commands and numbers are accepted.
4. THE Renderer SHALL draw the new fields from `t` and the word times only, so the same plan
   draws the same frames (`voice-to-video` 5.2), in the player and the export.

## Requirement 6: The Measurements see the motion

**User story:** As a visitor, I want the Customer's notes to stay true when things move.

### Acceptance criteria

1. THE Measurements SHALL use the same Motion code as the Renderer, so a moving, scaled,
   rotated or fading element is measured where and when it is drawn.
2. THE Measurements SHALL treat an element under 30 % opacity as not on screen.
3. THE Measurements SHALL add `flash`: an element whose opacity or visibility flips more
   than 3 times in one second fails, to protect viewers sensitive to flashing.

## Requirement 7: Tests

### Acceptance criteria

1. Unit tests SHALL cover: the Job rules in the Project store; the model retry and pacing;
   the autopilot loop with a fake engine (approved after two Rounds, the Job limit, a
   provider stop, a question that starts no Job, Stop); the Path parser and each new
   vocabulary refusal once; the Motion state at given times; and `flash`.
2. THE network test SHALL run one full Job on the scripted model from one visitor message:
   write, review, fix, review, approved, then the closing message.
3. No separate tests for drawing quality: it is checked by hand and in the live trial.

## Out of scope for this spec

- The visitor's own images, logos and clips (planned for V2).
- The redesign of the Workspace, including a transcript without scrolling.
- Sending images to the model, AI-generated images, music and sound effects.
- Hand editing on a timeline.
