// Whisper in a module Web Worker: audio samples in, words with times out, progress on the
// way. transformers.js and the ONNX Runtime files come from js/vendor/transformers/, so
// no third-party script runs. Only the model weights are fetched, once, from Hugging Face,
// and kept in the browser's Cache Storage. The audio never leaves the browser.
//
// Messages in:  {type: "run", samples: Float32Array (16 kHz mono), language: "en" | "fr" | null, device?: "wasm"}
// Messages out: {type: "progress", phase: "download", loaded, total}
//               {type: "progress", phase: "load" | "detect"}
//               {type: "progress", phase: "transcribe", ratio}
//               {type: "done", language, words, device}
//               {type: "error", message}

import { Transcriber } from "./transcriber.js";

const VENDOR = new URL("./vendor/transformers/", import.meta.url);
const SAMPLE_RATE = 16000;
const CHUNK_S = 30;
const STRIDE_S = 5;

let loaded = null; // {pipe, device}, kept for the next run

self.onmessage = async ({ data }) => {
  if (data?.type !== "run") return;
  try {
    const result = await run(data.samples, data.language, data.device);
    self.postMessage({ type: "done", ...result });
  } catch (error) {
    self.postMessage({ type: "error", message: String(error?.message || error) });
  }
};

/** :return: "webgpu" when this browser has a usable GPU adapter, else "wasm". */
async function pickDevice(forced) {
  if (forced === "wasm") return "wasm";
  try {
    if (self.navigator?.gpu && (await self.navigator.gpu.requestAdapter())) return "webgpu";
  } catch {
    // Fall through to WASM.
  }
  return "wasm";
}

/** Load the library and the model. WebGPU first; WASM when WebGPU fails. */
async function load(forced) {
  if (loaded && (!forced || loaded.device === forced)) return loaded;
  const { pipeline, env } = await import("./vendor/transformers/transformers.min.js");
  env.allowLocalModels = false;
  env.useBrowserCache = true;
  env.backends.onnx.wasm.wasmPaths = {
    mjs: new URL("ort-wasm-simd-threaded.asyncify.mjs", VENDOR).href,
    wasm: new URL("ort-wasm-simd-threaded.asyncify.wasm", VENDOR).href,
  };

  const files = new Map();
  const progress_callback = (e) => {
    if (e.status === "progress" && e.total) {
      files.set(e.file, { loaded: e.loaded, total: e.total });
      let got = 0;
      let all = 0;
      for (const f of files.values()) { got += f.loaded; all += f.total; }
      self.postMessage({ type: "progress", phase: "download", loaded: got, total: all });
    }
  };

  const wanted = await pickDevice(forced);
  const attempts = wanted === "webgpu" ? ["webgpu", "wasm"] : ["wasm"];
  let lastError = null;
  for (const device of attempts) {
    try {
      const dtype = device === "webgpu"
        ? { encoder_model: "fp32", decoder_model_merged: "q4" }
        : "q8";
      files.clear();
      const pipe = await pipeline("automatic-speech-recognition", Transcriber.MODEL, { device, dtype, progress_callback });
      loaded = { pipe, device };
      return loaded;
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}

/**
 * Detect the language from the first 30 s: the model's first generated token after the
 * start token is the language token.
 *
 * :return: A two-letter code, or "en" when detection fails.
 */
async function detectLanguage(pipe, samples) {
  try {
    const features = await pipe.processor(samples.subarray(0, CHUNK_S * SAMPLE_RATE));
    const out = await pipe.model.generate({ inputs: features.input_features, max_new_tokens: 3 });
    const ids = (out.sequences ?? out).tolist()[0].map(Number);
    for (const id of ids) {
      const token = pipe.tokenizer.decode([id], { skip_special_tokens: false });
      const m = /^<\|([a-z]{2,3})\|>$/.exec(token.trim());
      if (m) return m[1];
    }
  } catch {
    // Use the default below.
  }
  return "en";
}

async function run(samples, language, forced) {
  self.postMessage({ type: "progress", phase: "load" });
  const { pipe, device } = await load(forced);
  const seconds = samples.length / SAMPLE_RATE;

  let code = language;
  if (!code) {
    self.postMessage({ type: "progress", phase: "detect" });
    code = await detectLanguage(pipe, samples);
  }

  // The pipeline calls model.generate once per 30 s window, so each call is a step.
  const windows = seconds <= CHUNK_S ? 1 : Math.ceil((seconds - STRIDE_S) / (CHUNK_S - 2 * STRIDE_S));
  let done = 0;
  const generate = pipe.model.generate.bind(pipe.model);
  pipe.model.generate = async (...args) => {
    const out = await generate(...args);
    done += 1;
    self.postMessage({ type: "progress", phase: "transcribe", ratio: Math.min(done / windows, 1) });
    return out;
  };
  self.postMessage({ type: "progress", phase: "transcribe", ratio: 0 });
  let result;
  try {
    result = await pipe(samples, {
      return_timestamps: "word",
      chunk_length_s: CHUNK_S,
      stride_length_s: STRIDE_S,
      language: code,
      task: "transcribe",
    });
  } finally {
    pipe.model.generate = generate;
  }
  return { language: code, words: Transcriber.toWords(result.chunks || [], seconds), device };
}
