# Requirements: voice to video

## Introduction

This spec replaces the app builder of `core-build-loop` with a video maker. The visitor
brings their own recorded audio, such as their voice explaining something. The Studio
finds every word and when it is said, the Writer plans animated scenes that follow the
words, code draws them and exports a vertical or horizontal video. A picky Customer
reviews each version from measurements made in code, the team fixes what it complains
about, and the visitor sees the first version beside the approved one.

The code of `core-build-loop` stays as the base: the Project store, versions, Rounds and
`next_step`, the vocabulary and validator pattern, the agent network, the page shell, the
themes and the tests. The app sandbox, the harness and the App Tester are no longer needed.

Decisions taken before this spec:

- One mode only: the visitor's own audio. A generated voice-over (ElevenLabs) and filmed
  video come in later specs.
- Transcription runs in the visitor's browser, with Whisper and word timestamps. No
  separate spike: if it hits a wall, the fallback is a transcription API with word
  timestamps.
- The video is exported as MP4 where the browser can record it, and WebM otherwise.
- Agents write data, code does the work. No agent writes code that runs.

**Changed by `creative-autopilot`:** requirements 4.2, 7.1, 7.3, 7.4, 7.5, 7.6, 8.1 and 8.2 are
replaced there. The rest stands.

## Glossary

- **Studio**: the Grumble Studio website and its agent network.
- **Project**: one audio file and everything made from it in this browser: transcript,
  brief, video versions, Customer reviews and the Activity log.
- **Audio**: the recording the visitor brings.
- **Transcript**: the words of the Audio, each with its start and end time.
- **Brief**: what the visitor says the video is for, its audience and its tone, in one or
  two sentences.
- **Format**: vertical (1080 × 1920, for TikTok, Reels and Shorts) or horizontal
  (1920 × 1080).
- **Scene Vocabulary**: the fixed set of scene, element and animation types the Renderer can
  draw, defined in the design.
- **Scene plan**: the list of scenes for one video version, written as data in the Scene
  Vocabulary, each scene tied to a span of the Transcript.
- **Video version**: one Scene plan, numbered from 1, with its review.
- **Renderer**: deterministic code that draws a Scene plan over the Audio, frame by frame.
- **Measurements**: the facts code reads from a Scene plan and the Transcript, such as how
  long a text stays on screen or its contrast.
- **Review**: the Customer's verdict on one Video version: approved or not, the complaints,
  and the Measurements each complaint is based on.
- **Round**: one pass of "write or fix the Scene plan, then review it".
- **Writer**: the agent that plans and fixes the scenes.
- **Customer**: the agent that words the Review from the Measurements, as a picky and
  impatient viewer.
- **Activity log**: the list, shown on the page, of every agent step and site action.

## Requirement 1: Bring the audio

**User story:** As a visitor who cannot edit video, I want to give the Studio a recording
of my voice, so that the team can make a video around it.

### Acceptance criteria

1. THE Studio SHALL accept one audio file, by choosing it or dropping it on the page, in
   the formats the browser can decode, such as MP3, WAV, M4A, OGG and WebM.
2. THE Studio SHALL refuse, with a reason, a file that cannot be decoded, that is shorter
   than 5 seconds or longer than 3 minutes, or that is larger than 50 MB.
3. THE Studio SHALL let the visitor play the Audio on the page before anything is made.
4. THE Studio SHALL ask the visitor for the Format and an optional Brief before it starts.
5. WHEN a Project already exists and the visitor brings new Audio, THE Studio SHALL ask the
   visitor to confirm before it replaces the current Project.
6. THE Studio SHALL keep the Audio in this browser and SHALL NOT send it to any server or
   model provider.

## Requirement 2: Find every word and its time

**User story:** As a visitor, I want the Studio to know exactly when each word is said, so
that the text on screen matches my voice.

### Acceptance criteria

1. WHEN Audio is accepted, THE Studio SHALL transcribe it in the browser into a Transcript
   with a start and an end time for each word.
2. THE Studio SHALL support at least English and French audio.
3. WHILE the transcription runs, THE Studio SHALL show its progress, and a one-time
   download of the speech model with its size the first time.
4. THE Studio SHALL show the Transcript to the visitor, and let them correct a word's text
   without changing its times.
5. IF the transcription fails or finds no words, THEN THE Studio SHALL say so and keep the
   Audio, so the visitor can try again.
6. THE Agents SHALL receive the Transcript as text and times only, never the Audio.

## Requirement 3: Bring your own model key

**User story:** As a visitor, I want to use my own AI key, so that I pay for my own calls
and my key stays with me.

### Acceptance criteria

1. THE Studio SHALL use the runtime's AI model settings panel, with Google AI Studio
   (Gemini) as the default provider and the runtime's other presets available.
2. WHILE no key is saved, THE Studio SHALL say that a key is needed, link to where to get a
   Gemini key, and start no model call. Transcription SHALL work without a key.
3. THE Studio SHALL send the visitor's model key only to the selected model provider, and
   SHALL NOT put it in any published file, URL, prompt, action argument, Project data,
   Activity log or partner request.
4. THE Studio SHALL tell the visitor that the Transcript, the Brief and the Scene plans go
   to the model provider they selected, and that the Audio does not.

## Requirement 4: Plan the scenes

**User story:** As a visitor, I want the Writer to turn what I say into animated scenes,
so that the video explains my words.

### Acceptance criteria

1. WHEN a Transcript and a Format exist, THE Writer SHALL write a Scene plan that covers the
   Audio from its first word to its last, with each scene tied to a span of words.
2. THE Scene plan SHALL be data in the Scene Vocabulary: animated subtitles that follow the
   words, titles, key words, lists, numbers, shapes, icons and simple motion. The Writer
   SHALL NOT write code.
3. THE Studio SHALL validate every Scene plan in code and SHALL refuse, without changing
   anything, a plan that uses an unknown type, misses a field, points to words that do not
   exist, overlaps scenes in time, or places an element outside the frame, returning the
   first problem's path to the Writer.
4. WHEN the Studio refuses a Scene plan, THE Writer SHALL be able to try again within the
   same Round.
5. WHEN the Studio stores a Scene plan, THE Studio SHALL save it as a new Video version and
   add an Activity log entry with its number and a one-line summary by the Writer.

## Requirement 5: Draw and play the video

**User story:** As a visitor, I want to watch each version with my audio, so that I can
judge it myself.

### Acceptance criteria

1. WHEN a Video version is stored, THE Studio SHALL show it in a player, drawn by the
   Renderer in time with the Audio, in the chosen Format, scaled to fit.
2. THE Renderer SHALL draw the same frames for the same Scene plan and Transcript every
   time.
3. THE player SHALL let the visitor play, pause and seek, and SHALL show the current word.
4. THE Renderer SHALL use only fonts, icons and shapes served by the site, with no network
   request.

## Requirement 6: Review by a picky Customer

**User story:** As a visitor, I want a demanding viewer to tell me what is wrong with the
video, so that the team fixes it before I post it.

### Acceptance criteria

1. WHEN a Video version is stored, THE Studio SHALL compute its Measurements in code, at
   least:
   - each subtitle word shown no later than its start and no earlier than 0.3 s before it;
   - each text on screen long enough to read, at a reading speed set in the design;
   - text size relative to the frame height, and contrast at least WCAG AA against what is
     behind it;
   - in the vertical Format, no text in the areas the platforms cover with their buttons;
   - no element outside the frame or over another text;
   - no stretch longer than a set time where the picture does not change (pacing);
   - no stretch where words are spoken and no text is shown.
2. THE Customer SHALL word the Review from the Measurements only, in character, and SHALL
   NOT complain about anything the Measurements do not show.
3. THE Studio SHALL decide in code whether the version is approved: approved when no
   Measurement fails.
4. THE Studio SHALL show the Review: the verdict, the Customer's complaints, and for each
   complaint the time in the video and the Measurement behind it, with a button to jump the
   player to that time.
5. THE Studio SHALL NOT let an agent mark a Measurement as passed.

## Requirement 7: Fix in rounds

**User story:** As a visitor, I want the team to fix what the Customer complained about,
round after round, while I watch and decide when to go on.

### Acceptance criteria

1. WHEN the visitor asks to build or continue, THE Studio SHALL run one Round: the Writer
   writes or fixes the Scene plan, then the Studio measures it and the Customer reviews it.
2. WHEN a Round starts after a Review with complaints, THE Writer SHALL receive the failed
   Measurements with their times, and the current Scene plan.
3. WHEN a version is approved, THE Studio SHALL say so and stop starting Rounds on its own.
4. THE Studio SHALL run at most 3 Rounds per Project, and SHALL say so when the limit is
   reached, with what still fails.
5. THE Studio SHALL show the current Round and the limit, such as "Round 2 of 3".
6. WHEN a Round cannot finish within the runtime's limits for one message, THE Studio SHALL
   say which step it reached, keep everything done so far, and continue from that step on
   the visitor's next message.
7. THE Studio SHALL NOT report a Round, a stored version or an approval that did not happen.

## Requirement 8: Work with buttons, not commands

**User story:** As a visitor, I want to move the work forward with one click, so that I
never have to guess what to type.

### Acceptance criteria

1. THE Studio SHALL show, next to the conversation, the actions that fit the current step,
   decided in code, such as "Make the video", "Next round", "Export" and "Start again".
2. WHEN the visitor clicks an action, THE Studio SHALL send the matching request to the
   team, as if the visitor had typed it.
3. THE visitor SHALL still be able to type a request in their own words, such as "make the
   subtitles bigger".
4. THE conversation SHALL NOT cover the player, the Review or the version controls.
5. EACH message from the team SHALL show which agent it comes from.

## Requirement 9: See what the agents do

**User story:** As a visitor, I want to see each step the agents take, so that I can follow
the work and trust what it says.

### Acceptance criteria

1. THE Studio SHALL add an Activity log entry for each agent step and each site action, with
   the time, the agent or action, what it did, and which Project data it changed.
2. THE Studio SHALL show the Activity log on the page, newest entry first.
3. THE Activity log SHALL NOT contain any key or the Audio.

## Requirement 10: Before and after, versions and export

**User story:** As a visitor, I want to compare the first version with the final one and
take the video with me.

### Acceptance criteria

1. THE Studio SHALL keep every Video version with its Review.
2. THE Studio SHALL show the first version and the current version side by side, playing
   together, with the number of complaints of each.
3. THE visitor SHALL be able to open any version in the player and make it the current one,
   which the next Round starts from.
4. THE visitor SHALL be able to export the current version as a video file with the Audio:
   MP4 when the browser can record it, otherwise WebM, and THE Studio SHALL say which.
5. WHILE an export runs, THE Studio SHALL show its progress and let the visitor cancel it.
6. THE Studio SHALL keep the Project, the Audio included, in this browser across a page
   reload, and SHALL let the visitor delete it.

## Requirement 11: A conforming, hosted open agentic website

**User story:** As the entrant, I want the Studio to pass the challenge's Stage 1 check,
so that it qualifies.

### Acceptance criteria

1. THE Studio SHALL publish `agent-manifest.json`, the built `<network>.network.json`,
   `links.json`, the discovery files and the action bridge, built from the `.hocon` with the
   skill's `build_network.mjs` with no errors.
2. THE Studio SHALL be hosted on Vercel over HTTPS, with the headers in
   `.kiro/steering/tech.md`.
3. THE Studio's agents SHALL run in the visitor's browser on the runtime copied unchanged from
   the skill, with a front agent and at least one other agent, acting on the page only
   through registered site actions.
4. WHEN a site action gets arguments it cannot use, such as made-up values, THE action SHALL
   return `{ok: false, reason}`, change nothing, and SHALL NOT throw.
5. WHEN `node conformance/check_site.mjs <hosted url>` runs from the challenge repository,
   THE result SHALL be PASS.
6. IF the runtime fails to start, THEN THE Studio SHALL say so on the page, and the Audio,
   the Transcript, the player and the export SHALL keep working.

## Requirement 12: Tests

**User story:** As the entrant, with few credits, I want only the tests that protect the
submission.

### Acceptance criteria

1. THE project SHALL keep the Node tests adapted from the skill's templates, updated for
   the new site actions and network, with one full Round on the scripted model.
2. THE project SHALL include unit tests for the Scene plan validator and the Measurements.
3. THE project SHALL NOT include separate tests or spikes for the transcription or the
   export; they are checked by hand in the browser.

## Out of scope for this spec

- A generated voice-over. A later spec adds ElevenLabs: the visitor pastes an ElevenLabs
  key and the audio is generated. That spec changes the key rule for that key only.
- Filmed video: a later spec takes the audio out of an uploaded video and draws over it.
- Music, sound effects, stock images and AI-generated images.
- Editing the video by hand on a timeline.

## Open points for the design

- The Scene Vocabulary: which scenes, elements and animations the Renderer draws.
- The Whisper model (tiny or base), where it is served from, its download size, and how
  long it takes for 1 minute of audio on an ordinary laptop.
- Where the Customer lives: an agent in the Studio's network, or a partner site of its own,
  as the prototype's Gérard did.
- The thresholds: reading speed, smallest text size, the platforms' covered areas,
  longest static stretch.
- How one Round fits in 90 seconds and 24 agent calls on Gemini's free tier.
- The new layout: the conversation beside the work, and where the action buttons sit.
- What of `core-build-loop`'s code is kept, changed or removed.
