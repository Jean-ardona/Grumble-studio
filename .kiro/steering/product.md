# Grumble Studio: product

**Build. Grumble. Fix.**

## What it is

Grumble Studio is an open agentic website where a visitor brings a recording of their own
voice and a team of AI agents turns it into a finished video: animated subtitles that
follow every word, plus titles, key words, lists and numbers that explain what is being
said, in the style of TikTok and YouTube Shorts. The visitor chooses a vertical or a
horizontal format and downloads the video.

The team does not build once and stop. A Customer agent, a deliberately picky and impatient
viewer, reviews each version from measurements made in code, and complains: the subtitles
run ahead, the text is too small, nothing moves for five seconds. The complaints go back
to the Writer, who fixes the video. The visitor does not push this along: they say what
they want once, the team repeats write, measure and fix by itself (up to three rounds per
request) until the Customer has nothing left to complain about, and the visitor gets a
finished video with a short note on anything that could still be better.

Other tools generate a video once. Grumble Studio builds it, gets grumbled at, and fixes
it, and shows the first version beside the approved one.

## Who it is for

- People who want videos but cannot edit: small business owners, teachers, students and
  creators who are not technical.
- They bring their own AI key and pay only for their own model calls. Nothing is hosted
  for them but a static page.

## The real problem

Video tools make one clip and stop, and the person who made it is the last one to see what
is wrong with it. Late subtitles, unreadable text and boring pacing are the reasons people
scroll past. Grumble Studio makes a demanding viewer part of the loop, and makes their
objections visible, specific and a little funny.

## The team

| Role | Kind | Job |
| --- | --- | --- |
| Transcriber | Code (Whisper in the browser) | Finds every word of the audio and when it is said. No agent: the timing is a fact |
| Studio Lead | LLM agent | Talks to the visitor, follows the next step decided in code, delegates |
| Writer | LLM agent | Turns the words into a Scene plan, a list of animated scenes in a fixed vocabulary. Fixes it from the review |
| Renderer | Code | Draws the Scene plan frame by frame over the audio, and exports the video |
| Measurements | Code | Measures sync, reading time, text size, contrast, safe zones, overflow, overlap and pacing |
| Customer | LLM agent | Words the measurements as complaints, in character. Cannot complain about what code did not measure |

## Principles

- **Code decides, the AI explains.** Timing, drawing, measuring and approval are code.
  Agents write scene plans and words, never code that runs, and never a verdict.
- **The visitor asks, the team delivers.** The Writer composes animation freely as data: free
  shapes, strokes that draw themselves, keyframes, loops, transitions, subtitle styles. A wish the
  vocabulary cannot do is answered straight, never faked.
- **Everything is visible.** The Activity log shows what each agent did and which Project
  data it changed. Nothing happens off screen.
- **The visitor stays in control.** The audio never leaves their browser. Their key stays in
  their browser. They ask for what they imagine in their own words, and the team does it
  or says plainly what it could not do. They can stop the work at any time.
- **A small thing that works beats a big thing that is half broken.**
- **Distinctive, non-generic visual design.** One dark theme with a voice: grumpy, warm,
  funny.

## The website

- A start screen: bring an audio, say what the video is about, choose the format.
- A workspace: the chat fixed on the left, with one line of plain progress while the team works and no step buttons; on the right the player,
  the transcript, the review, the versions and the team.
- A before and after view: the first version, the complaints, the approved version.
- Export as MP4, or WebM where the browser cannot record MP4.

## Later

- A generated voice-over: the visitor pastes an ElevenLabs key and the audio is made for
  them. This needs one exception to the key rule, for that key only.
- A filmed video: the audio is taken out of an uploaded video and the graphics are drawn
  over it.
- The Customer as a partner network on its own site, callable by other agentic websites.

## Out of scope

- Hand editing on a timeline, music, sound effects, stock footage and AI-generated images.
- Hosting or publishing the video. The visitor downloads it.
- Accounts, payments or saved projects on a server.
