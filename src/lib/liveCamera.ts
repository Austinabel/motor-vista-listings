// The live camera for "Show me the car now". Pictures come straight from the phone's camera, never
// from the gallery, and every frame is stamped "LIVE" with the date and time plus the Motorcars.ng mark.

import { LIVE_VIDEO_SECONDS } from "@/lib/wavechat";
import { MediaError, VIDEO_TYPES, canvasBlob, drawLiveStamp, drawWatermark, fitWithin, liveStampText } from "@/lib/watermark";

const MAX_PHOTO_EDGE = 1600;
const MAX_VIDEO_EDGE = 1280;

export const canUseLiveCamera = () =>
  typeof navigator !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia);

export const canRecordLiveVideo = () =>
  typeof MediaRecorder !== "undefined" &&
  "captureStream" in HTMLCanvasElement.prototype &&
  VIDEO_TYPES.some((type) => MediaRecorder.isTypeSupported(type));

/** Opens the back camera, with the microphone when allowed. */
export const openCamera = async (): Promise<MediaStream> => {
  if (!canUseLiveCamera()) throw new MediaError("This browser can't open the camera. Use Chrome or Safari on your phone.");
  const video = { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } };
  try {
    return await navigator.mediaDevices.getUserMedia({ video, audio: true });
  } catch (first) {
    try {
      // Sound is optional; the picture is not
      return await navigator.mediaDevices.getUserMedia({ video, audio: false });
    } catch (error) {
      const name = (error as DOMException)?.name ?? (first as DOMException)?.name;
      if (name === "NotAllowedError" || name === "SecurityError") {
        throw new MediaError("Camera access is blocked. Allow the camera for this site in your browser settings, then try again.");
      }
      if (name === "NotFoundError" || name === "OverconstrainedError") {
        throw new MediaError("No camera was found. Open this chat on your phone to take a live look.");
      }
      if (name === "NotReadableError") throw new MediaError("The camera is in use by another app. Close it and try again.");
      throw new MediaError("The camera couldn't be opened. Try again.");
    }
  }
};

const frameCanvas = (video: HTMLVideoElement, maxEdge: number) => {
  if (!video.videoWidth || !video.videoHeight) throw new MediaError("The camera isn't ready yet. Try again in a moment.");
  const { width, height } = fitWithin(video.videoWidth, video.videoHeight, maxEdge);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new MediaError("This browser can't prepare pictures.");
  const paint = () => {
    ctx.drawImage(video, 0, 0, width, height);
    drawLiveStamp(ctx, width, height, liveStampText());
    drawWatermark(ctx, width, height);
  };
  return { canvas, paint };
};

/** A stamped JPEG of what the camera sees right now. */
export const snapPhoto = async (video: HTMLVideoElement): Promise<Blob> => {
  const { canvas, paint } = frameCanvas(video, MAX_PHOTO_EDGE);
  paint();
  return canvasBlob(canvas, "image/jpeg", 0.86);
};

export interface LiveClip {
  video: Blob;
  seconds: number;
}

export interface Recording {
  /** Stops early; the clip so far is kept. */
  stop(): void;
  done: Promise<LiveClip>;
}

/** Records the camera with the stamps burned in, stopping by itself at 15 seconds. */
export const recordClip = (video: HTMLVideoElement, stream: MediaStream, onTick: (seconds: number) => void): Recording => {
  if (!canRecordLiveVideo()) throw new MediaError("This browser can't record video here. Send a live photo instead.");
  const { canvas, paint } = frameCanvas(video, MAX_VIDEO_EDGE);
  paint();
  const output = canvas.captureStream(30);
  stream.getAudioTracks().forEach((track) => output.addTrack(track));

  const mimeType = VIDEO_TYPES.find((type) => MediaRecorder.isTypeSupported(type))!;
  const recorder = new MediaRecorder(output, { mimeType, videoBitsPerSecond: 2_000_000, audioBitsPerSecond: 96_000 });
  const chunks: Blob[] = [];
  recorder.ondataavailable = (event) => { if (event.data.size > 0) chunks.push(event.data); };

  const started = performance.now();
  let frame = 0;
  let seconds = 0;
  const stop = () => {
    if (recorder.state !== "inactive") recorder.stop();
  };
  const draw = () => {
    paint();
    seconds = (performance.now() - started) / 1000;
    onTick(Math.min(seconds, LIVE_VIDEO_SECONDS));
    if (seconds >= LIVE_VIDEO_SECONDS) stop();
    else frame = requestAnimationFrame(draw);
  };
  // Timers keep running when frames don't (a backgrounded tab), so the limit always holds
  const limit = window.setTimeout(stop, LIVE_VIDEO_SECONDS * 1000);

  const done = new Promise<LiveClip>((resolve, reject) => {
    recorder.onstop = () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(limit);
      output.getVideoTracks().forEach((track) => track.stop());
      const blob = new Blob(chunks, { type: mimeType.split(";")[0] });
      const length = Math.min(LIVE_VIDEO_SECONDS, Math.round(((performance.now() - started) / 1000) * 10) / 10);
      if (blob.size === 0 || length < 1) reject(new MediaError("That was too short. Record for at least a second."));
      else resolve({ video: blob, seconds: length });
    };
  });

  recorder.start(500);
  frame = requestAnimationFrame(draw);
  return { stop, done };
};
