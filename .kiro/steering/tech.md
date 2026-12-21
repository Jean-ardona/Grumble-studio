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
  90 seconds. After 90 s, no new agent or partner call starts. So one build round runs per
  message, not the whole loop.
- `max_steps` per agent invocation: 12 by default.
- Action data, sly_data included, is capped at **64 KB** (`runtime/actions.js`, `cloneData`).
  The generated app must stay under about 60 KB.
- The consent card shows the first 140 characters of a partner request.
- A partner network gets only the request text, the sly_data fields the calling agent's
  `allow.to_downstream.sly_data` names, and the actions its own bridge shares.
- Tool calls written in the same model reply all start from the same sly_data. A call that
  needs data another call writes must come in the next reply. Say so in the instructions.
- `read` and `write` actions run without a dialog; only `irreversible` actions ask first.
  Show every write in the dashboard, and make file changes undoable.

## Proven by the prototype (`Grumble-studio/prototype/`)

`node Grumble-studio/prototype/run_check.mjs` runs Studio on 127.0.0.1:8080 and Gérard on
localhost:8081 in headless Chrome on the mock model. A live run on Gemini gave the same
result. The proven path:

1. A Studio site action returns the app in `sly_data.app_bundle` (listed in its
   `slyData.writes`). The runtime takes it out before the model reads the result.
2. The Studio agent's `allow.to_downstream.sly_data` names `app_bundle`, so the partner
   call carries it.
3. Gérard's front agent calls his bridge action, whose `slyData.reads` lists `app_bundle`.
   It runs in a hidden frame on Gérard's origin and receives the exact bytes (same SHA-256).
4. His code returns findings with evidence. The model words them and invents none.

Without the allow rule, Gérard receives nothing.

## Generated code safety

- The generated app is untrusted code. Never run it with both `allow-scripts` and
  `allow-same-origin` on the Studio's origin: it could read the visitor's key from
  storage. Run it with scripts only in an opaque-origin sandbox, or from a separate origin,
  and talk to it with `postMessage`.
- Partner bridge frames are hidden, so they have no layout. Customer sites parse the app
  with `DOMParser` and never run it. Anything that needs a screen, such as tap target sizes,
  is measured by the Studio's visible preview and sent along in `app_bundle`.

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
- The prototype's end-to-end check in headless Chrome, extended for each spec.
- Do not add other tests unless a spec asks for them.
