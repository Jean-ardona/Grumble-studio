Vendored, unchanged, from npm:

- transformers.min.js: @huggingface/transformers 4.3.2, dist/transformers.min.js (Apache 2.0,
  see LICENSE-transformers.txt). This bundle includes the ONNX Runtime web JavaScript (MIT).
- ort-wasm-simd-threaded.asyncify.mjs and .wasm: onnxruntime-web 1.31.0-dev.20260914-8d85527a0,
  dist/ (MIT). The library loads them for WebGPU and for WASM; js/transcribe-worker.js points
  env.backends.onnx.wasm.wasmPaths at them, so nothing loads from a CDN.

To update: npm install @huggingface/transformers, copy the same three files, and keep the
two versions in step.
