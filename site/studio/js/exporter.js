// Exports a version as a video file with the audio. The canvas is recorded at full size
// with MediaRecorder while the audio plays, so it runs in real time (a 1-minute video takes
// 1 minute). MP4 when the browser can record it, otherwise WebM. See design.md "Export".

import { Layout } from "./layout.js";
import { Renderer } from "./renderer.js";

/**
 * Records a plan, a transcript and the audio into one file.
 */
export class Exporter {
  /** In order of preference. */
  static TYPES = [
    { mime: "video/mp4;codecs=avc1,mp4a.40.2", ext: "mp4", label: "MP4" },
    { mime: "video/mp4", ext: "mp4", label: "MP4" },
    { mime: "video/webm;codecs=vp9,opus", ext: "webm", label: "WebM" },
    { mime: "video/webm", ext: "webm", label: "WebM" },
  ];
  static FPS = 30;

  /**
   * :return: The first type this browser can record, {mime, ext, label}, or null.
   */
  static pickType() {
    if (typeof MediaRecorder === "undefined") return null;
    return Exporter.TYPES.find((t) => MediaRecorder.isTypeSupported(t.mime)) || null;
  }

  /**
   * :param brief: The Project's brief.
   * :param n: The version number.
   * :param ext: "mp4" or "webm".
   * :return: Such as "grumble-order-a-custom-cake-v2.mp4".
   */
  static fileName(brief, n, ext) {
    const words = String(brief).toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(Boolean).slice(0, 5);
    return `grumble-${words.join("-") || "video"}-v${n}.${ext}`;
  }

  /**
   * Record the video. Rejects with an Error named "AbortError" when the signal aborts.
   *
   * :param plan: The Scene plan.
   * :param transcript: The transcript.
   * :param format: "vertical" or "horizontal".
   * :param audioUrl: An object URL of the audio.
   * :param type: A type from pickType.
   * :param onProgress: Called with a number from 0 to 1.
   * :param signal: An AbortSignal to cancel.
   * :return: {blob, type}.
   */
  static async run({ plan, transcript, format, audioUrl, type, onProgress = () => {}, signal }) {
    const aborted = () => Object.assign(new Error("Export cancelled."), { name: "AbortError" });
    if (signal?.aborted) throw aborted();
    await Renderer.ready().catch(() => {});
    const frame = Layout.frame(format);
    const canvas = document.createElement("canvas");
    canvas.width = frame.w;
    canvas.height = frame.h;
    const ctx = canvas.getContext("2d");
    const audio = new Audio();
    audio.src = audioUrl;
    audio.preload = "auto";
    const audioCtx = new AudioContext();
    const source = audioCtx.createMediaElementSource(audio);
    const sink = audioCtx.createMediaStreamDestination();
    source.connect(sink);
    const stream = new MediaStream([
      ...canvas.captureStream(Exporter.FPS).getVideoTracks(),
      ...sink.stream.getAudioTracks(),
    ]);
    const recorder = new MediaRecorder(stream, { mimeType: type.mime });
    const chunks = [];
    recorder.addEventListener("dataavailable", (e) => { if (e.data.size) chunks.push(e.data); });

    let frameRequest = 0;
    const cleanup = () => {
      cancelAnimationFrame(frameRequest);
      audio.pause();
      for (const track of stream.getTracks()) track.stop();
      audioCtx.close().catch(() => {});
    };
    const draw = () => {
      Renderer.drawFrame(ctx, plan, transcript, audio.currentTime, frame);
      const d = audio.duration;
      if (Number.isFinite(d) && d > 0) onProgress(Math.min(1, audio.currentTime / d));
      frameRequest = requestAnimationFrame(draw);
    };

    return new Promise((resolve, reject) => {
      const stopped = new Promise((done) => recorder.addEventListener("stop", done, { once: true }));
      const cancel = () => {
        cleanup();
        if (recorder.state !== "inactive") recorder.stop();
        stopped.then(() => reject(aborted()));
      };
      signal?.addEventListener("abort", cancel, { once: true });
      audio.addEventListener("ended", async () => {
        if (signal?.aborted) return;
        draw();
        cancelAnimationFrame(frameRequest);
        recorder.stop();
        await stopped;
        cleanup();
        onProgress(1);
        resolve({ blob: new Blob(chunks, { type: type.mime.split(";")[0] }), type });
      }, { once: true });
      audio.addEventListener("error", () => {
        cleanup();
        if (recorder.state !== "inactive") recorder.stop();
        reject(new Error("The audio could not be played for the export."));
      }, { once: true });
      audio.currentTime = 0;
      recorder.start(1000);
      draw();
      audioCtx.resume().then(() => audio.play()).catch((error) => {
        cleanup();
        if (recorder.state !== "inactive") recorder.stop();
        reject(error);
      });
    });
  }
}
