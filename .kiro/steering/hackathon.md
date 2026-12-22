# Open Agentic Web Challenge: what Grumble Studio must meet

Sources: the Official Rules (https://cognizant-agenticweb.devpost.com/rules, read from the
Wayback Machine copy of 6 December 2026) and the challenge repository, a local copy of
which is at `../agentic-web-main`.

## Dates

- Submissions close **Monday 11 January 2027, 8:00 am Pacific (16:00 UTC)**. Plan to submit by
  10 January.
- Judging: 11 to 18 January 2027. Winners announced around 19 January.
- The site must stay up, free and unrestricted, until judging ends.

## Stage 1: pass or fail

The project must be a conforming open agentic website. Judges run
`node conformance/check_site.mjs <url>` from the challenge repository on every submission.
Run it ourselves on the hosted site before submitting, and keep it passing.

The site must have:

- a public `.json` agent network file and an `agent-manifest.json`, served with CORS;
- a runtime that runs the network in the browser, not on a server;
- an interface to interact with the network;
- optionally, settings for the visitor's model and key;
- a network that acts on the website through site actions, and that calls other agentic
  websites and can be called by them.

## Stage 2: four equally weighted criteria

1. **Technological Implementation**: how well it is built, and how well it uses the open
   agentic web specification. Also the first tie-breaker.
2. **Design**: a complete, coherent product experience, not a technical proof of concept.
3. **Potential Impact**: a credible, specific case for a real problem for a real audience,
   shown working. Tools or services built and shared with the community count here.
4. **Quality of the Idea**: a creative, non-obvious use of an open agentic website, with a
   real understanding of the problem.

How Grumble Studio answers them:

- Agents do real jobs in a loop: the Writer plans scenes, code measures them, the Customer
  sends them back, the Writer fixes them. Code decides pass, fail and approval, so the AI never
  grades its own work.
- The site acts only through registered site actions, and the visitor's audio never leaves
  their browser: the agents work from the transcript.
- Later, the Customer can become a partner network on its own origin, called after consent
  and given the plan as named private context (`sly_data`), as the prototype proved. It would
  then be a shared service: any agentic website could call it. Publish and document it if so.

## Submission checklist

- [ ] Public HTTPS URL of the site, passing `check_site.mjs`.
- [ ] Text description of features and functionality, in English.
- [ ] Video **under 2 minutes**, public on YouTube, showing the site running in a browser,
      with the entrant explaining it in their own voice (not AI-generated). No copyrighted
      music, no third-party trademarks without permission.
- [ ] One or more screenshots.
- [ ] Links to the tools shared with the community, if any (such as a shared Customer).
- [ ] If the project uses Mozilla Otari: the Otari account email and one or two sentences
      on a problem met with Otari. Grumble Studio defaults to Gemini, so this applies only
      if Otari becomes part of the project.
- [ ] Optional: a pull request adding the sites to `docs/agentic_websites.md`, after the
      user agrees, since it publishes them.

## Rules to respect while building

- All submission materials in English.
- Original work, solely owned by the entrant. Open source is allowed when we build on it:
  keep the runtime's Apache 2.0 license file and notices, and publish the repository as
  open source.
- Third-party APIs and data only within their terms (Gemini API terms included).
- No harmful or malicious code. Agents write only data (scene plans and words); nothing they
  write runs as code.
- Projects that existed before 11 November 2026 must be significantly updated. Grumble
  Studio is new.
