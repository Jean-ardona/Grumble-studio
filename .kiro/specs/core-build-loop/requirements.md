# Requirements: core build loop

## Introduction

This spec covers the first working version of Grumble Studio: the visitor types an idea,
agents turn it into acceptance checks and a one-page app, the app runs in an isolated
preview, a deterministic Tester checks it, and the Developer fixes what fails, one round
per visitor message. The result is hosted on Vercel and passes the challenge's Stage 1
conformance check.

The customer panel, the full dashboard, the before and after view and the Designer come in
later specs. This spec leaves room for them but does not build them.

See `.kiro/steering/product.md`, `hackathon.md` and `tech.md` for the product, the rules
and the technical ground rules this spec follows.

## Glossary

- **Studio**: the Grumble Studio website and its agent network.
- **Project**: one idea and everything made from it in this browser: acceptance checks,
  app versions, test reports and the activity log.
- **App**: the single HTML file the Developer writes, with its CSS and JavaScript inline.
- **App version**: one saved state of the App, numbered from 1.
- **Acceptance check**: one testable statement about the App, written as data in the
  Check Vocabulary, such as "typing a task and pressing Add adds one item to the list".
- **Check Vocabulary**: the fixed set of step and expectation types the Tester can run,
  defined in the design.
- **Health check**: a check the Tester runs on every App whatever the idea, such as "the
  page loads without an uncaught error".
- **Tester**: deterministic code that runs the Health checks and Acceptance checks on an
  App version in the Preview and produces a Test report.
- **Test report**: the Tester's result for one App version: each check with pass or fail,
  and for each failure the steps that reproduce it and what was expected and seen.
- **Round**: one pass of "write or fix the App, then test it".
- **Preview**: the isolated frame where the App runs.
- **Product Manager**: the agent that turns the idea into Acceptance checks. In this spec it
  writes only the checks; later specs give it the written spec and the complaints.
- **Developer**: the agent that writes and fixes the App.
- **Activity log**: the list, shown on the page, of every agent step and site action in the
  Project.

## Requirement 1: Enter an idea

**User story:** As a visitor who cannot code, I want to describe the app I need in a
sentence or two, so that the team can build it.

### Acceptance criteria

1. THE Studio SHALL show an idea box that accepts between 10 and 500 characters.
2. WHEN the visitor submits an idea, THE Studio SHALL start a new Project with that idea and
   show the idea at the top of the Project.
3. WHEN an idea needs something out of scope, such as a backend, a database, sign-in,
   payments, several pages or data from other websites, THE Studio SHALL say which part it
   cannot build and why, and offer to build the rest as a one-page app that keeps its data in
   the browser.
4. WHEN a Project already exists and the visitor submits a new idea, THE Studio SHALL ask
   the visitor to confirm before it replaces the current Project.
5. THE Studio SHALL offer at least three example ideas the visitor can pick with one click.

## Requirement 2: Bring your own model key

**User story:** As a visitor, I want to use my own AI key and choose my provider, so that
I pay for my own calls and my key stays with me.

### Acceptance criteria

1. THE Studio SHALL use the runtime's AI model settings panel, with Google AI Studio
   (Gemini) as the default provider and the runtime's other presets available.
2. WHILE no key is saved, THE Studio SHALL say that a key is needed, link to where to get a
   Gemini key, and start no model call.
3. THE Studio SHALL send the visitor's key only to the selected model provider, and SHALL
   NOT put it in any published file, URL, prompt, action argument, Project data, Activity
   log or partner request.
4. THE Studio SHALL tell the visitor that their idea, the App and the page data the agents
   read go to the model provider they selected.
5. THE Studio SHALL let the visitor delete the saved setup, as the runtime's panel does.

## Requirement 3: Turn the idea into acceptance checks

**User story:** As a visitor, I want the team to agree on what "working" means before it
builds, so that the result can be checked instead of trusted.

### Acceptance criteria

1. WHEN a Project starts, THE Product Manager SHALL write between 3 and 8 Acceptance checks
   that cover the features the idea asks for, each with a one-sentence plain-language title.
2. THE Studio SHALL validate every Acceptance check against the Check Vocabulary in code, and
   SHALL refuse a check that uses an unknown step, an unknown expectation or a missing field,
   returning the reason to the Product Manager.
3. THE Studio SHALL show the Acceptance checks to the visitor, in plain language, before the
   first Round runs.
4. WHEN the visitor asks to change, add or remove an Acceptance check, THE Product Manager
   SHALL update the checks, and THE Studio SHALL validate them again.
5. THE Studio SHALL NOT let an agent mark an Acceptance check as passed. Only the Tester
   decides pass or fail.

## Requirement 4: Write the app

**User story:** As a visitor, I want the Developer to write a small app that does what my
idea says, so that I can use it.

### Acceptance criteria

1. WHEN a Round starts and no App version exists, THE Developer SHALL write the App from the
   idea and the Acceptance checks.
2. THE Studio SHALL store the App only through a site action that refuses, without changing
   anything, an App that:
   - is larger than 60 KB;
   - is not a complete HTML document;
   - loads anything from the network, such as a script, a style sheet, a font, an image or a
     `fetch` call to an http or https address;
   - opens other windows or navigates away.
3. WHEN the site action refuses an App, THE Studio SHALL return the reason to the Developer,
   and the Developer SHALL be able to try again within the same Round.
4. WHEN the site action stores an App, THE Studio SHALL save it as a new App version and add
   an entry to the Activity log with the version number, its size and a one-line summary of
   the change written by the Developer.
5. THE App SHALL keep any data it saves in the browser.

## Requirement 5: Run the app in an isolated preview

**User story:** As a visitor, I want to see and use the app while it is built, without the
generated code being able to reach my key or the Studio.

### Acceptance criteria

1. WHEN a new App version is stored, THE Studio SHALL load it in the Preview.
2. THE Preview SHALL run the App's scripts in a frame that cannot read the Studio's storage,
   cookies or page, and cannot navigate the Studio's window.
3. THE Preview SHALL block every network request the App makes.
4. THE visitor SHALL be able to use the App in the Preview, and switch the Preview between a
   desktop view, where the App runs at 1280 × 760 inside a browser window frame, and a phone
   view, where it runs at 390 × 844 inside a phone frame. The App SHALL run at that real size,
   and the whole frame SHALL be scaled down to fit the card, with the scale shown.
5. IF the App throws an uncaught error in the Preview, THEN THE Studio SHALL show the error
   message next to the Preview and keep the Studio working.

## Requirement 6: Test the app in code

**User story:** As a visitor, I want every version tested the same way, so that "it works"
means the checks passed and not that an AI said so.

### Acceptance criteria

1. WHEN a new App version is stored, THE Tester SHALL run every Health check and every
   Acceptance check on it in the Preview, and produce a Test report.
2. THE Health checks SHALL include at least:
   - the page loads and shows visible content;
   - no uncaught error happens while the page loads or while any check runs;
   - the App made no network request;
   - at 390 px wide, the page has no horizontal scroll;
   - the App is at most 60 KB.
3. THE Tester SHALL give the same Test report for the same App version and the same checks
   every time it runs.
4. FOR each failed check, THE Test report SHALL give the steps that reproduce it, what was
   expected and what the Tester saw.
5. IF a check does not finish within 5 seconds, THEN THE Tester SHALL mark it failed with
   "timed out" and go on with the next check.
6. THE Tester SHALL reset the App's saved data before each check, so that one check cannot
   change another's result.
7. THE Studio SHALL show the Test report as a pass count and a list of checks, each with
   pass or fail and, for a failure, its steps, expected and seen.

## Requirement 7: Fix in rounds

**User story:** As a visitor, I want the team to fix what failed, round after round, while
I watch and decide when to go on.

### Acceptance criteria

1. WHEN the visitor sends a message that asks to build or continue, THE Studio SHALL run one
   Round: the Developer writes or fixes the App, then the Tester tests the new version.
2. WHEN a Round starts and the last Test report has failures, THE Developer SHALL receive
   the failed checks with their steps, expected and seen, and the current App.
3. WHEN every check in a Test report passes, THE Studio SHALL say that the App passed all
   checks and stop starting Rounds on its own.
4. THE Studio SHALL run at most 3 Rounds per Project in this spec, and SHALL say so when the
   limit is reached, with the checks that still fail.
5. THE Studio SHALL show the current Round number and the limit, such as "Round 2 of 3".
6. WHEN a Round cannot finish within the runtime's limits for one message, THE Studio SHALL
   say which step it reached, keep everything done so far, and continue from that step on the
   visitor's next message.
7. THE Studio SHALL NOT report a Round, a stored App version or a passed check that did not
   happen.

## Requirement 8: See what the agents do

**User story:** As a visitor, I want to see each step the agents take, so that I can follow
the build and trust what it says.

### Acceptance criteria

1. THE Studio SHALL add an Activity log entry for each agent step and each site action, with
   the time, the agent or action, what it did, and which Project data it changed.
2. THE Studio SHALL show the Activity log next to the chat and the Preview, newest entry
   first, without the visitor having to open developer tools.
3. THE Activity log SHALL NOT contain the visitor's key.

## Requirement 9: Versions, undo and download

**User story:** As a visitor, I want to go back to an earlier version and take the app with
me, so that a bad fix never loses a good version.

### Acceptance criteria

1. THE Studio SHALL keep every App version of the Project with its Test report.
2. THE visitor SHALL be able to open any App version in the Preview, and to make it the
   current version, which the next Round then starts from.
3. THE visitor SHALL be able to download the current App as one HTML file.
4. THE Studio SHALL keep the Project in this browser across a page reload, and SHALL let the
   visitor delete it.
5. THE Studio SHALL keep the Project only in this browser, and SHALL send it nowhere except
   to the visitor's model provider as part of agent requests.

## Requirement 10: A conforming, hosted open agentic website

**User story:** As the entrant, I want the Studio to pass the challenge's Stage 1 check from
the first hosted version, so that later work only adds to a site that already qualifies.

### Acceptance criteria

1. THE Studio SHALL publish `agent-manifest.json`, the built `<network>.network.json`,
   `links.json`, the discovery files and the action bridge, built from the `.hocon` with the
   skill's `build_network.mjs` with no errors.
2. THE Studio SHALL be hosted on Vercel over HTTPS, with the headers in
   `.kiro/steering/tech.md`, from a `vercel.json` in the site folder.
3. THE Studio's agents SHALL run in the visitor's browser on the runtime copied unchanged from
   the skill.
4. THE Studio's network SHALL have a front agent and at least one other agent, and SHALL act
   on the page only through registered site actions.
5. WHEN a site action gets arguments it cannot use, such as made-up values, THE action SHALL
   return `{ok: false, reason}` and change nothing, and SHALL NOT throw.
6. WHEN `node conformance/check_site.mjs <hosted url>` runs from the challenge repository,
   THE result SHALL be PASS.
7. IF the runtime fails to start, THEN THE Studio SHALL say so on the page instead of showing
   a chat that cannot answer.

## Requirement 11: Tests

**User story:** As the entrant, I want automated tests that run without a key, so that each
change can be checked before it is hosted.

### Acceptance criteria

1. THE project SHALL include Node tests, adapted from the skill's test templates, that run
   every site action, the network's validity and one full Round on the scripted model.
2. THE project SHALL include Tester tests that run each Health check and each Check
   Vocabulary type on known good and known broken Apps, and expect the same Test report on
   two runs.
3. THE project SHALL include an end-to-end check in headless Chrome, extending
   `Grumble-studio/prototype/run_check.mjs`, that runs one Round on the mock model and checks the
   Preview's isolation: the App cannot read the Studio's storage and its network requests are
   blocked.

## Open points for the design

- The Check Vocabulary: which steps (such as type, click, wait) and expectations (such as an
  element exists, its text contains, a count changes) the Tester supports.
- How the Preview is isolated: an opaque-origin sandbox talking through `postMessage`, or a
  separate origin.
- Which agents call which site actions, and how one Round fits in 90 seconds and 24 agent
  calls, including how many model calls the Developer may need.
- The default Gemini model, and whether its free tier allows the model calls of one Round.
