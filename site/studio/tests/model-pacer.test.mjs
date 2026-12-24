// Unit tests for js/model-pacer.js. Run from Grumble-studio/: node --test site/studio/tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import { ModelPacer } from "../js/model-pacer.js";

const http = (status, body = "") => Object.assign(new Error(`HTTP ${status}`), { name: "ProviderHttpError", status, body });

/** A pacer on a fake clock. sleep advances the clock and records the waits. */
function pacer(events = []) {
  const clock = { t: 1_000_000, waits: [] };
  const p = new ModelPacer({
    now: () => clock.t,
    sleep: async (ms) => { clock.waits.push(ms / 1000); clock.t += ms; },
    onEvent: (e) => events.push(e),
  });
  return { p, clock, events };
}

/** A call that fails with each error in turn, then answers. */
function flaky(...errors) {
  let n = 0;
  const call = async () => {
    n += 1;
    if (errors.length) throw errors.shift();
    return { ok: true };
  };
  call.count = () => n;
  return call;
}

test("a 503 is retried after a wait that grows, and then succeeds", async () => {
  const { p, clock, events } = pacer();
  const call = flaky(http(503), http(503));
  assert.deepEqual(await p.run(call), { ok: true });
  assert.equal(call.count(), 3);
  assert.deepEqual(clock.waits, [2, 5]);
  assert.deepEqual(events.map((e) => [e.kind, e.status, e.seconds, e.attempt]), [["retry", 503, 2, 1], ["retry", 503, 5, 2]]);
});

test("each of 429, 500, 502, 503 and 504 is retried", async () => {
  for (const status of [429, 500, 502, 503, 504]) {
    const { p } = pacer();
    const call = flaky(http(status));
    assert.deepEqual(await p.run(call), { ok: true }, String(status));
    assert.equal(call.count(), 2, String(status));
  }
});

test("a bad key, a bad request or a missing model is not retried", async () => {
  for (const status of [400, 401, 403, 404]) {
    const { p, clock } = pacer();
    const call = flaky(http(status));
    await assert.rejects(p.run(call), { status });
    assert.equal(call.count(), 1, String(status));
    assert.deepEqual(clock.waits, []);
  }
});

test("an error with no status that is not a network failure is not retried", async () => {
  const { p } = pacer();
  const call = flaky(new Error("An AI provider key is required."));
  await assert.rejects(p.run(call), /key is required/);
  assert.equal(call.count(), 1);
});

test("after four retries the last error is thrown", async () => {
  const { p, clock } = pacer();
  const call = flaky(http(503), http(503), http(503), http(503), http(503));
  await assert.rejects(p.run(call), { status: 503 });
  assert.equal(call.count(), 5);
  assert.deepEqual(clock.waits, [2, 5, 12, 30]);
});

test("the provider's retry hint is used, and a long one is not waited for", async () => {
  const { p, clock } = pacer();
  const body = JSON.stringify({ error: { details: [{ retryDelay: "28s" }] } });
  await p.run(flaky(http(429, body)));
  assert.deepEqual(clock.waits, [28]);
  const text = pacer();
  await text.p.run(flaky(http(429, "Please retry in 3.2s.")));
  assert.deepEqual(text.clock.waits, [4]);
  const long = pacer();
  const call = flaky(http(429, '"retryDelay": "300s"'));
  await assert.rejects(long.p.run(call), { status: 429 });
  assert.equal(call.count(), 1);
  const header = pacer();
  await header.p.run(flaky(Object.assign(http(503), { retryAfter: 7 })));
  assert.deepEqual(header.clock.waits, [7]);
});

test("a network failure is retried twice, a deadline or an abort never", async () => {
  const network = () => Object.assign(new Error("Couldn't connect"), { name: "ProviderError", code: "LLM_NETWORK_ERROR" });
  const a = pacer();
  const call = flaky(network(), network(), network());
  await assert.rejects(a.p.run(call), { code: "LLM_NETWORK_ERROR" });
  assert.equal(call.count(), 3);
  for (const name of ["AbortError", "TimeoutError"]) {
    const b = pacer();
    const c = flaky(Object.assign(new Error("stop"), { name, status: 503 }));
    await assert.rejects(b.p.run(c), { name });
    assert.equal(c.count(), 1, name);
  }
});

test("a call whose signal aborted is not retried", async () => {
  const { p } = pacer();
  const controller = new AbortController();
  const call = async () => { controller.abort(new DOMException("out of time", "TimeoutError")); throw http(503); };
  await assert.rejects(p.run(call, controller.signal), { status: 503 });
});

test("the real sleep stops when the signal aborts", async () => {
  const controller = new AbortController();
  const started = Date.now();
  const waiting = ModelPacer.sleep(5000, controller.signal);
  controller.abort(new DOMException("out of time", "TimeoutError"));
  await assert.rejects(waiting, { name: "TimeoutError" });
  assert.ok(Date.now() - started < 1000);
  await assert.rejects(ModelPacer.sleep(5000, controller.signal), { name: "TimeoutError" });
});

test("without a 429 nothing is slowed; after one, 12 calls a minute for 5 minutes", async () => {
  const fast = pacer();
  for (let i = 0; i < 30; i += 1) await fast.p.run(async () => i);
  assert.deepEqual(fast.clock.waits, [], "a paid key runs at full speed");

  const { p, clock, events } = pacer();
  await p.run(flaky(http(429, "")));           // the 429 starts the pacing
  const start = clock.waits.length;
  for (let i = 0; i < 20; i += 1) await p.run(async () => i);
  const paced = clock.waits.slice(start);
  assert.ok(paced.length > 0, "calls were spaced");
  assert.ok(events.some((e) => e.kind === "pace"));
  // Within any 60 s window there are at most 12 calls.
  const times = p.calls;
  for (let i = 12; i < times.length; i += 1) assert.ok(times[i] - times[i - 12] >= 60_000, `call ${i}`);
  // After 5 minutes the pacing is over.
  clock.t += ModelPacer.PACE_FOR_MS + 1;
  const before = clock.waits.length;
  for (let i = 0; i < 20; i += 1) await p.run(async () => i);
  assert.equal(clock.waits.length, before);
});

test("install wraps chat on the class once, for every instance, and passes the arguments on", async () => {
  class Client {
    constructor() { this.fails = 1; }
    async chat(args) {
      if (this.fails-- > 0) throw http(503);
      return { echoed: args.model, self: this };
    }
  }
  const { clock } = pacer();
  const first = ModelPacer.install(Client, { now: () => clock.t, sleep: async (ms) => { clock.t += ms; } });
  assert.equal(ModelPacer.install(Client), first, "a second install changes nothing");
  const c = new Client();
  const r = await c.chat({ model: "m" });
  assert.equal(r.echoed, "m");
  assert.equal(r.self, c, "this is kept");
  assert.equal(new Client().fails, 1);
});

test("an event carries the status and wait, never the error's text", async () => {
  const { p, events } = pacer();
  await p.run(flaky(http(503, "key=AIzaSyA1234567890abcdefghijklmnopqrstuv")));
  assert.equal(JSON.stringify(events).includes("AIza"), false);
});
