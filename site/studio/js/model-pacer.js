// Retries model calls the provider could not take right now, and spaces calls after a
// provider said "too many". The runtime stays unchanged: install() wraps `chat` on the
// runtime's LlmClient class from site.js, so every client the runtime makes is covered.
// See design.md "The model pacer" (creative-autopilot).
//
// It never reads, stores or logs the visitor's key: it looks at an error's status and
// at the provider's retry hint, and passes the error on unchanged.

/**
 * Wraps a model client's `chat` with retries and pacing.
 */
export class ModelPacer {
  /** HTTP statuses worth another try: too many calls, and the provider's own trouble. */
  static RETRY_STATUSES = [429, 500, 502, 503, 504];
  /** Seconds to wait before retry 1, 2, 3 and 4 when the provider gives no hint. */
  static WAITS = [2, 5, 12, 30];
  /** A network failure may be a wrong URL, so it gets fewer tries. */
  static MAX_NETWORK_RETRIES = 2;
  /** A provider asking for more than this many seconds is not worth waiting for here. */
  static MAX_HINT_SECONDS = 60;
  /** After a 429: at most PACE_CALLS calls in PACE_WINDOW_MS, for PACE_FOR_MS. */
  static PACE_CALLS = 12;
  static PACE_WINDOW_MS = 60_000;
  static PACE_FOR_MS = 5 * 60_000;

  /**
   * :param options.now: Returns the time in milliseconds. For tests.
   * :param options.sleep: (ms, signal) => Promise that rejects when the signal aborts.
   * :param options.onEvent: Called with {kind: "retry" | "pace", status, seconds, attempt}
   *   before each wait, so the page can trace it and show it.
   */
  constructor({ now = () => Date.now(), sleep = ModelPacer.sleep, onEvent = () => {} } = {}) {
    this.now = now;
    this.sleep = sleep;
    this.onEvent = onEvent;
    this.calls = [];
    this.paceUntil = 0;
  }

  /**
   * Wrap a client class once: `chat` on its prototype.
   *
   * :param ClientClass: A class with a `chat(args)` method, such as the runtime's LlmClient.
   * :param options: As the constructor.
   * :return: The ModelPacer, or the one already installed on this class.
   */
  static install(ClientClass, options) {
    if (ClientClass.prototype.chat.__paced) return ClientClass.prototype.chat.__paced;
    const pacer = new ModelPacer(options);
    const original = ClientClass.prototype.chat;
    const paced = function chat(args) {
      return pacer.run(() => original.call(this, args), args?.signal);
    };
    paced.__paced = pacer;
    ClientClass.prototype.chat = paced;
    return pacer;
  }

  /**
   * Run one model call with pacing and retries.
   *
   * :param call: () => Promise of the model's reply.
   * :param signal: The call's AbortSignal: the deadline, or the visitor steering.
   * :return: The reply. Throws the last error when it cannot be retried or retries ran out.
   */
  async run(call, signal) {
    let attempt = 0;
    for (;;) {
      await this.pace(signal);
      this.calls.push(this.now());
      try {
        return await call();
      } catch (error) {
        if (signal?.aborted) throw error;
        const kind = ModelPacer.classify(error);
        if (!kind.retry) throw error;
        if (kind.status === 429) this.paceUntil = this.now() + ModelPacer.PACE_FOR_MS;
        const limit = kind.network ? ModelPacer.MAX_NETWORK_RETRIES : ModelPacer.WAITS.length;
        if (attempt >= limit) throw error;
        if (kind.hint !== null && kind.hint > ModelPacer.MAX_HINT_SECONDS) throw error;
        const seconds = kind.hint !== null ? Math.max(1, Math.ceil(kind.hint)) : ModelPacer.WAITS[attempt];
        attempt += 1;
        this.onEvent({ kind: "retry", status: kind.status, network: kind.network, seconds, attempt });
        await this.sleep(seconds * 1000, signal);
      }
    }
  }

  /** After a 429, wait until the last minute holds fewer than PACE_CALLS calls. */
  async pace(signal) {
    for (;;) {
      const now = this.now();
      if (now >= this.paceUntil) return;
      this.calls = this.calls.filter((t) => now - t < ModelPacer.PACE_WINDOW_MS);
      if (this.calls.length < ModelPacer.PACE_CALLS) return;
      const ms = this.calls[0] + ModelPacer.PACE_WINDOW_MS - now;
      this.onEvent({ kind: "pace", status: 429, seconds: Math.ceil(ms / 1000), attempt: 0 });
      await this.sleep(ms, signal);
    }
  }

  /**
   * Decide whether an error is worth a retry.
   *
   * :param error: What `chat` threw.
   * :return: {retry, status, network, hint}: hint is the provider's wait in seconds, or null.
   */
  static classify(error) {
    const none = { retry: false, status: null, network: false, hint: null };
    if (!error || error.name === "AbortError" || error.name === "TimeoutError") return none;
    const status = Number.isInteger(error.status) ? error.status : null;
    if (status !== null) {
      return { retry: ModelPacer.RETRY_STATUSES.includes(status), status, network: false, hint: ModelPacer.hint(error) };
    }
    if (error.code === "LLM_NETWORK_ERROR") return { retry: true, status: null, network: true, hint: null };
    return none;
  }

  /**
   * The provider's wait in seconds, from a Retry-After value the error carries, or from
   * the reply text ("retryDelay": "28s", "Please retry in 28.3s"). Null when it gives none.
   */
  static hint(error) {
    if (Number.isFinite(error.retryAfter) && error.retryAfter >= 0) return error.retryAfter;
    const text = String(error.body || "");
    const m = text.match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/) || text.match(/retry in (\d+(?:\.\d+)?)\s*s/i);
    return m ? Number(m[1]) : null;
  }

  /** A sleep that stops when the signal aborts, with the signal's reason. */
  static sleep(ms, signal) {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) return reject(signal.reason);
      const done = () => { signal?.removeEventListener("abort", stop); resolve(); };
      const timer = setTimeout(done, ms);
      const stop = () => { clearTimeout(timer); reject(signal.reason); };
      signal?.addEventListener("abort", stop, { once: true });
    });
  }
}
