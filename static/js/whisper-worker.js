import { env, pipeline } from "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.6/dist/transformers.min.js";

env.allowLocalModels = false;
env.backends.onnx.wasm.numThreads = 1;
let recognize;

async function load(model, device) {
  const files = new Map();
  let last = 0;
  function progress_callback(event) {
    if (event.status !== "progress") return;
    files.set(event.file, event.loaded);
    const bytes = Array.from(files.values()).reduce((a, b) => a + b, 0);
    const mb = Math.floor(bytes / 1e6);
    if (mb > last) postMessage({ type: "progress", mb });
    last = mb;
  }
  if (device !== "wasm" && navigator.gpu) {
    try {
      const adapter = (await navigator.gpu.requestAdapter({ powerPreference: "high-performance" })) || (await navigator.gpu.requestAdapter());
      if (adapter && !adapter.isFallbackAdapter && !adapter.info?.isFallbackAdapter) {
        return await pipeline("automatic-speech-recognition", model, {
          device: "webgpu", dtype: { encoder_model: "fp32", decoder_model_merged: "q4" }, progress_callback,
        });
      }
    } catch { /* WebGPU belum tentu mendukung model ini. */ }
  }
  return pipeline("automatic-speech-recognition", model, { device: "wasm", dtype: "q8", progress_callback });
}

self.onmessage = async ({ data: { model, device, language, samples } }) => {
  try {
    recognize ??= await load(model, device);
    postMessage({ type: "ready" });
    const opts = { chunk_length_s: 30, stride_length_s: 5 };
    if (language && language !== "auto") Object.assign(opts, { language, task: "transcribe" });
    const result = await recognize(samples, opts);
    postMessage({ type: "result", text: String(result.text || "").trim() });
  } catch (error) {
    console.warn("[Whisper]", error.message);
    postMessage({ type: "error" });
  }
};
