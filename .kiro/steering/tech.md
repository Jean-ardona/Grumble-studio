# Grumble Studio: technical ground rules

The challenge repository is at `../agentic-web-main`. Its agentify-website skill
(`skills/agentify-website/`) and the MVP spec (`docs/worldwide_agentic_web_mvp_spec.md`)
are the references. Paths below are relative to that repository unless they start with
`Grumble-studio/`.

## Stack

- Static sites only: HTML, CSS and JavaScript modules, no build step and no framework
  unless a spec decides otherwise. Node 22 or newer for scripts and tests.
- The browser runtime is copied unchanged from `skills/agentify-website/runtime/` into
  each site's `runtime/`. Never edit it. Keep its `LICENSE.txt` (Apache 2.0).
- Each site's network is written in `<network>.hocon` and built with
  `node skills/agentify-website/scripts/build_network.mjs <network>.hocon --manifest agent-manifest.json`.
  Never edit generated files by hand: `<network>.network.json`, `agent-mcp.json`,
  `.well-known/`, `bridge/action-bridge.html`, `bridge/agent-manifest.json`.
- Agent instructions and persona prompts live in the `.hocon` files, through
  `commondefs.replacement_strings`, so each role can be read and tuned alone.
- Serve locally with `skills/agentify-website/scripts/serve_site.mjs`. Linked sites run
  on different host names (`127.0.0.1`, `localhost`, `[::1]`) so the key cookie stays apart.

## Hosting: Vercel

- One Vercel project per site, so each site has its own origin, such as
  `grumble-studio.vercel.app` and `grumble-gerard.vercel.app`. Sites on one origin would
  share the visitor's key and skip the consent card.
- Each site has a `vercel.json` that sends `Access-Control-Allow-Origin: *` on
  `agent-manifest.json`, `<network>.network.json`, `links.json`, `agent-mcp.json` and the two
  `.well-known/nsdeploy*.json` files, and this policy on `runtime/sandbox-worker.js`:
  `default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'`.
- No `X-Frame-Options` or `frame-ancestors` on `bridge/`: callers frame it.
- If a page sends a Content-Security-Policy, allow the model router and each partner's
  origin in `connect-src`, and each partner's origin in `frame-src`.
- Partner URLs on `localhost` work only on this machine. Before hosting, replace them with
  the https URLs in `tools`, `link_labels` and `allowed_peers`, then rebuild.

## Model: Gemini by default

- `llm_router.base_url` and `byok_router`: `https://generativelanguage.googleapis.com/v1beta/openai`,
  the runtime's Google AI Studio preset. The visitor brings their own key (BYOK).
- Tested in the prototype: `gemini-3.5-flash-lite` called from the browser, with tool
  calls, partner calls and the bridge. Pick the default model in the first spec's design,
  and check the free tier's rate limits against the number of model calls per round.
- The provider stays pluggable: the settings panel offers the runtime's other presets.

## Runtime limits that shape the design

- Per visitor message: at most 4 partner calls, 1 per partner network, 24 agent calls and
  90 seconds. After 90 s, no new agent or partner call starts. So one runtime turn runs one
  Round (write or fix the scenes, then review). A Job (one visitor request) is several turns,
  run by the page: see `creative-autopilot`.
- `max_steps` per agent invocation: 12 by default.
- Action data, sly_data included, is capped at **64 KB** (`runtime/actions.js`, `cloneData`).
  A Scene plan stays under 32 KB, and the audio never goes through an action.
- The consent card shows the first 140 characters of a partner request.
- A partner network gets only the request text, the sly_data fields the calling agent's
  `allow.to_downstream.sly_data` names, and the actions its own bridge shares.
- Tool calls written in the same model reply all start from the same sly_data. A call that
  needs data another call writes must come in the next reply. Say so in the instructions.
- `read` and `write` actions run without a dialog; only `irreversible` actions ask first.
  Show every write in the dashboard, and make file changes undoable.

## Page-level wrappers (creative-autopilot)

- The runtime stays unchanged. After boot, site.js wraps engine.runTurn (the Autopilot: it
  runs the turns of a Job, stops on a rule, and writes the closing message from stored data)
  and the model client's chat (the pacer: retries on 429, 5xx and network errors, never on
  400, 401, 403 or 404, and spaces calls after a 429).
- The visitor's key is never read or logged by either wrapper. Retries and waits are logged
  without headers or bodies.
- Free tier: Gemini's 15 calls per minute is why the pacer exists. A Job of 3 Rounds is about
  40 to 50 model calls.

## What the prototype proved (`Grumble-studio/prototype/`)

`node Grumble-studio/prototype/run_check.mjs` ran Studio on 127.0.0.1:8080 and Gérard on
localhost:8081 in headless Chrome on the mock model, and a live run on Gemini gave the same
result. It proved that a Studio action can return named private context (`sly_data`), that
the agent's `allow.to_downstream.sly_data` carries it to a partner network, and that the
partner's bridge action receives the exact bytes and returns findings with evidence. It is
the model for a Customer on its own site, a later option. The prototype is history: it
tested an app builder.

## Data, not code, from the agents

- Agents write data: a Scene plan in a fixed vocabulary, and words. Nothing an agent writes
  is run as code. Code validates the plan, draws it on a canvas and measures it, so there is
  no sandbox for generated code.
- Every action refuses what it cannot use with `{ok: false, reason, field}`, and the
  validator names the path of the first problem so the Writer can fix it in the same round.
- The Customer may only complain about a Measurement that failed. `save_complaints`
  refuses any other.

## Audio, transcription and video

- The visitor's audio stays in the browser: IndexedDB for keeping it, never sent to a
  model provider, a server or a partner. Agents receive the transcript as text and times.
- Transcription is code: Whisper (base, multilingual) run by transformers.js in a Web
  Worker, with word timestamps. transformers.js and the ONNX Runtime files are served by the
  site; the model weights download once from Hugging Face into the browser's cache.
- Drawing is a pure function of the plan, the transcript and the time `t`: no clock, no
  `Math.random`, so the same plan gives the same frames.
- Export is `MediaRecorder` on the canvas stream plus the audio, in real time. Use MP4
  where `MediaRecorder.isTypeSupported` accepts it, WebM otherwise, and say which.
- The model key rule: only the runtime reads the visitor's model key. A later ElevenLabs
  voice option adds one exception: a separate ElevenLabs key, read by one Studio module,
  used only to call ElevenLabs. That spec updates this file.
## Stage 1 conformance

- The page check drives the chat through the reference runtime's layout (`#ns-key`,
  `#ns-input`, `#ns-send`) or `data-agent-check` marks. Keep one of them working.
- It calls every offered action with made-up values, such as `https://example.invalid/` and
  `Stage 1 check`. Actions must return `{ok: false, reason}` for bad input, never throw.
- It never contacts partner sites and blocks GETs of other origins' `agent-manifest.json`.
  The Studio must still answer, and a refused partner call must give a clear result.
- Run `node conformance/check_site.mjs <hosted url>` before every submission-relevant change.

## Tests

- Node tests from `skills/agentify-website/templates/tests/`, with the scripted model, for
  every action and network.
- Unit tests for the Scene vocabulary, the layout, the Measurements and the Project store.
- Transcription and export are checked by hand in the browser, not by separate tests.
- Do not add other tests unless a spec asks for them.
