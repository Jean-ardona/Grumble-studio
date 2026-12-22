// The Transcriber: decodes the visitor's audio to 16 kHz mono and sends it to the Whisper
// worker (js/transcribe-worker.js). The audio stays in this browser. See design.md
// "Transcription".

export class Transcriber {
  /**
   * The speech model. Whisper base, multilingual, with word timestamps. If it is too slow
   * on an ordinary laptop (over 1x real time on WASM), switch to
   * "onnx-community/whisper-tiny_timestamped": this is the one constant to change.
   */
  static MODEL = "onnx-community/whisper-base_timestamped";
  static SAMPLE_RATE = 16000;
  static LANGUAGES = { en: "English", fr: "French" };

  constructor() {
    this.worker = null;
    this.pending = null;
  }

  /**
   * Decode an audio file to mono 16 kHz samples.
   *
   * :param blob: The audio file.
   * :return: A Promise of a Float32Array.
   */
  static async decode(blob) {
    const Ctx = globalThis.AudioContext || globalThis.webkitAudioContext;
    const ctx = new Ctx();
    let buffer;
    try {
      buffer = await ctx.decodeAudioData(await blob.arrayBuffer());
    } catch {
      throw new Error("This browser could not decode that audio.");
    } finally {
      ctx.close();
    }
    const length = Math.ceil(buffer.duration * Transcriber.SAMPLE_RATE);
    // An offline context at 16 kHz with one channel resamples and mixes down in one go.
    const offline = new OfflineAudioContext(1, length, Transcriber.SAMPLE_RATE);
    const source = offline.createBufferSource();
    source.buffer = buffer;
    source.connect(offline.destination);
    source.start();
    return (await offline.startRendering()).getChannelData(0).slice();
  }

  /**
   * Turn the model's word chunks into the Transcript's words: numbered from 0, in
   * seconds rounded to 0.01, punctuation kept, empty words dropped, times that never go
   * backwards and never pass the audio's end.
   *
   * :param chunks: [{text, timestamp: [start, end]}] from transformers.js.
   * :param seconds: The audio's length.
   * :return: [{i, text, start, end}].
   */
  static toWords(chunks, seconds) {
    const words = [];
    let last = 0;
    for (const chunk of chunks) {
      const text = String(chunk?.text ?? "").trim().slice(0, 60);
      if (!text) continue;
      const [rawStart, rawEnd] = chunk.timestamp || [];
      const start = Math.min(Math.max(Number.isFinite(rawStart) ? rawStart : last, last), seconds);
      const end = Math.min(Math.max(Number.isFinite(rawEnd) ? rawEnd : start + 0.3, start), seconds);
      words.push({ i: words.length, text, start: Math.round(start * 100) / 100, end: Math.round(end * 100) / 100 });
      last = start;
    }
    return words;
  }

  /**
   * Transcribe an audio file.
   *
   * :param blob: The audio file.
   * :param options.language: "en", "fr", or null to detect it.
   * :param options.device: "wasm" to skip WebGPU. Default: WebGPU when available.
   * :param options.onProgress: Called with {phase: "decode" | "load" | "download" | "detect"
   *   | "transcribe", loaded?, total?, ratio?}.
   * :return: A Promise of {language, words, device}. Rejects with an Error fit to show
   *   the visitor, or with Error("cancelled").
   */
  async run(blob, { language = null, device = null, onProgress = () => {} } = {}) {
    if (this.pending) throw new Error("The speech model is already working.");
    onProgress({ phase: "decode" });
    const samples = await Transcriber.decode(blob);
    this.worker = new Worker(new URL("./transcribe-worker.js", import.meta.url), { type: "module" });
    return new Promise((resolve, reject) => {
      this.pending = { reject };
      const finish = (fn, value) => {
        this.worker?.terminate();
        this.worker = null;
        this.pending = null;
        fn(value);
      };
      this.worker.onmessage = ({ data }) => {
        if (data.type === "progress") onProgress(data);
        else if (data.type === "done") finish(resolve, { language: data.language, words: data.words, device: data.device });
        else if (data.type === "error") finish(reject, new Error(data.message));
      };
      this.worker.onerror = (e) => finish(reject, new Error(e.message || "The speech model stopped."));
      this.worker.postMessage({ type: "run", samples, language, device }, [samples.buffer]);
    });
  }

  /** Stop a running transcription. The Promise from run() rejects with "cancelled". */
  cancel() {
    if (!this.pending) return;
    const { reject } = this.pending;
    this.worker?.terminate();
    this.worker = null;
    this.pending = null;
    reject(new Error("cancelled"));
  }
}
