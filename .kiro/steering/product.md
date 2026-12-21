# Grumble Studio: product

**Build. Grumble. Fix.**

## What it is

Grumble Studio is an open agentic website where a visitor types an idea for a small app and
watches a team of AI agents build it. The team does not build once and stop. Customer
personas, each one an agent network on its own website, use the app, grumble about what
gets in their way, and send it back to be fixed. The loop repeats until the customers
approve it or the round limit is reached.

Other tools build once. Grumble Studio builds, tests, gets grumbled at, and fixes, until
the app works for the people who will use it.

## Who it is for

- People who cannot code, such as a shop owner or a student, who want a small working
  tool and pay only for their own model calls.
- Developers who want a quick tested prototype before they build properly.
- Builders of other agentic websites, who can call the customer panel to have their own
  site reviewed by the same personas.

## The real problem

AI-generated apps are usually checked by the people who made them, not by the people who
will use them: an older shop owner who reads without glasses, someone who reads the
language poorly, someone on a phone. Grumble Studio makes those users part of the build
loop, and makes their objections visible and funny instead of a checklist nobody reads.

## The team

| Role | Kind | Job |
| --- | --- | --- |
| Product Manager | LLM agent | Turns the idea into a short spec with acceptance criteria. Reads complaints and updates the spec. |
| Designer | LLM agent | Turns the spec into a screen plan and a style guide. |
| Developer | LLM agent | Writes and fixes the app: one HTML page, under 60 KB. |
| Tester | Deterministic code | Runs the app in the preview against the acceptance criteria and lists bugs with steps. An LLM may only word the report. |
| Customers | Partner agent networks, one per site | Each persona reviews the app with its own deterministic checks, then grumbles in character about what the checks found. |

## Customer personas (proposal, to settle in the customer panel spec)

| Persona | Who | Cares about |
| --- | --- | --- |
| Gérard | 58, runs a hardware shop, no patience, reads without glasses | Too many clicks, clutter, jargon, small text |
| Margaret | 78, low vision | Contrast, text size, labels, keyboard use |
| Amina | Reads the app's language poorly | Plain words, the page's declared language, icons without text |
| Leo | On a cheap phone with a slow connection | Tap target size, page weight, layout at 390 px |

Personas grumble, but they are never insulting, and they only complain about findings
their code returned, quoting the evidence.

## Principles

- **Code decides, the AI explains.** Whether a test passes and whether a customer finding
  exists is decided by deterministic code. Models write code, specs and words, never
  verdicts.
- **Everything is visible.** The dashboard shows what each agent did, why, and which files
  it changed. Nothing happens off screen.
- **A small thing that works beats a big thing that is half broken.**
- **The visitor stays in control.** Their key stays in their browser. They agree before
  any customer site is contacted.
- **Distinctive, non-generic visual design.** The site has a voice: grumpy, warm, funny.

## The website

- An idea box and the AI model settings.
- A live dashboard with one card per agent: what it is doing, why, and the files it changed.
- A round counter and a timeline of bugs and complaints found and fixed.
- A live preview of the app being built.
- A before and after view: the first version, the complaints, then the approved version.
  This is the proof that it is not a one-shot generator.

## Out of scope

- Apps with more than one file, a backend, a database or sign-in.
- Hosting or publishing the generated app. The visitor can download it.
- Accounts, payments or saved projects on a server.
