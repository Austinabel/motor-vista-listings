// Stamps "Motorcars.ng" on listing photos and videos on the seller's device, before upload, so every
// copy that leaves the site carries the mark. Photos are also resized and videos re-encoded, which
// keeps uploads small for buyers on mobile data.

export const WATERMARK_TEXT = "Motorcars.ng";
export const MAX_VIDEO_SECONDS = 60;
const MAX_PHOTO_EDGE = 2000;
const MAX_VIDEO_EDGE = 1280;

export class MediaError extends Error {}
/** The browser blocked playback until the person taps; the picker offers a button that retries. */
export class NeedsTapError extends MediaError {}

/** Draws the mark in the bottom-right corner, sized to the picture, readable on light and dark scenes. */
export const drawWatermark = (ctx: CanvasRenderingContext2D, width: number, height: number) => {
  const size = Math.max(14, Math.round(Math.max(width, height) * 0.032));
  const margin = Math.round(size * 0.8);
  ctx.save();
  ctx.font = `800 ${size}px system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif`;
  ctx.textAlign = "right";
  ctx.textBaseline = "bottom";
  ctx.shadowColor = "rgba(0, 0, 0, 0.55)";
  ctx.shadowBlur = Math.round(size * 0.25);
  ctx.lineWidth = Math.max(1, Math.round(size * 0.08));
  ctx.strokeStyle = "rgba(0, 0, 0, 0.35)";
  ctx.strokeText(WATERMARK_TEXT, width - margin, height - margin);
  ctx.fillStyle = "rgba(255, 255, 255, 0.82)";
  ctx.fillText(WATERMARK_TEXT, width - margin, height - margin);
  ctx.restore();
};

/** "LIVE · date, time" in Lagos time, as stamped on live looks. */
export const liveStampText = (at: Date = new Date()) =>
  `LIVE · ${at.toLocaleString("en-NG", { timeZone: "Africa/Lagos", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" })}`;

/** A red "LIVE" label with the date and time in the top-left corner, for pictures taken with the live camera. */
export const drawLiveStamp = (ctx: CanvasRenderingContext2D, width: number, height: number, text: string) => {
  const size = Math.max(13, Math.round(Math.max(width, height) * 0.026));
  const pad = Math.round(size * 0.5);
  const margin = Math.round(size * 0.8);
  ctx.save();
  ctx.font = `700 ${size}px system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif`;
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  const boxWidth = ctx.measureText(text).width + pad * 2;
  ctx.fillStyle = "rgba(220, 38, 38, 0.88)";
  ctx.fillRect(margin, margin, boxWidth, size + pad * 2);
  ctx.fillStyle = "#ffffff";
  ctx.fillText(text, margin + pad, margin + pad);
  ctx.restore();
};

/** Scales a size down so its longer edge is at most `max`, keeping even numbers (video encoders need them). */
export const fitWithin = (width: number, height: number, max: number) => {
  const scale = Math.min(1, max / Math.max(width, height));
  const even = (value: number) => Math.max(2, Math.round((value * scale) / 2) * 2);
  return { width: even(width), height: even(height) };
};

export const canvasBlob = (canvas: HTMLCanvasElement, type: string, quality: number) =>
  new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new MediaError("The photo couldn't be prepared."))), type, quality)
  );

const decodePhoto = async (file: Blob): Promise<{ source: CanvasImageSource; width: number; height: number; close: () => void }> => {
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    return { source: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() };
  } catch {
    // Older browsers: fall back to an <img>, which also applies the camera's rotation
    const url = URL.createObjectURL(file);
    try {
      const image = new Image();
      image.src = url;
      await image.decode();
      return { source: image, width: image.naturalWidth, height: image.naturalHeight, close: () => URL.revokeObjectURL(url) };
    } catch {
      URL.revokeObjectURL(url);
      throw new MediaError("This photo can't be read. Use a JPEG or PNG photo.");
    }
  }
};

/** A resized JPEG with the watermark. */
export const watermarkPhoto = async (file: Blob): Promise<Blob> => {
  const photo = await decodePhoto(file);
  try {
    const { width, height } = fitWithin(photo.width, photo.height, MAX_PHOTO_EDGE);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new MediaError("This browser can't prepare photos.");
    ctx.drawImage(photo.source, 0, 0, width, height);
    drawWatermark(ctx, width, height);
    return await canvasBlob(canvas, "image/jpeg", 0.86);
  } finally {
    photo.close();
  }
};

export const VIDEO_TYPES = [
  "video/mp4;codecs=avc1.42E01F,mp4a.40.2",
  "video/mp4",
  "video/webm;codecs=vp9,opus",
  "video/webm;codecs=vp8,opus",
  "video/webm",
];

export const canWatermarkVideo = () =>
  typeof MediaRecorder !== "undefined" &&
  typeof HTMLCanvasElement !== "undefined" &&
  "captureStream" in HTMLCanvasElement.prototype &&
  VIDEO_TYPES.some((type) => MediaRecorder.isTypeSupported(type));

const once = (target: EventTarget, ok: string, fail = "error") =>
  new Promise<void>((resolve, reject) => {
    const done = () => { target.removeEventListener(ok, done); target.removeEventListener(fail, failed); resolve(); };
    const failed = () => { target.removeEventListener(ok, done); target.removeEventListener(fail, failed); reject(new MediaError("This video can't be read. Try an MP4 from your phone's camera.")); };
    target.addEventListener(ok, done);
    target.addEventListener(fail, failed);
  });

export interface WatermarkedVideo {
  video: Blob;
  poster: Blob;
  seconds: number;
}

/** Reads a video's length without processing it. */
export const videoSeconds = async (file: Blob): Promise<number> => {
  const url = URL.createObjectURL(file);
  const element = document.createElement("video");
  element.preload = "metadata";
  element.src = url;
  try {
    await once(element, "loadedmetadata");
    return element.duration;
  } finally {
    URL.revokeObjectURL(url);
  }
};

/**
 * Plays the video once into a canvas with the watermark drawn on every frame and records the result,
 * sound included. Takes as long as the video itself; `onProgress` reports 0 to 1.
 */
export const watermarkVideo = async (file: Blob, onProgress: (share: number) => void, signal?: AbortSignal): Promise<WatermarkedVideo> => {
  if (!canWatermarkVideo()) throw new MediaError("This browser can't add the watermark to videos. Use Chrome, Edge or Safari.");

  const url = URL.createObjectURL(file);
  const element = document.createElement("video");
  element.playsInline = true;
  element.preload = "auto";
  element.src = url;
  let audio: AudioContext | null = null;
  let frame = 0;

  try {
    await once(element, "loadedmetadata");
    const seconds = element.duration;
    if (!Number.isFinite(seconds) || seconds <= 0) throw new MediaError("This video can't be read. Try an MP4 from your phone's camera.");
    if (seconds > MAX_VIDEO_SECONDS + 0.5) throw new MediaError("Videos can be up to 1 minute. Trim it on your phone, then add it again.");

    const { width, height } = fitWithin(element.videoWidth || 1280, element.videoHeight || 720, MAX_VIDEO_EDGE);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new MediaError("This browser can't prepare videos.");
    const paint = () => {
      ctx.drawImage(element, 0, 0, width, height);
      drawWatermark(ctx, width, height);
    };

    // Cover picture from about a second in
    element.currentTime = Math.min(1, seconds / 2);
    await once(element, "seeked");
    paint();
    const poster = await canvasBlob(canvas, "image/jpeg", 0.85);
    element.currentTime = 0;
    await once(element, "seeked");
    paint();

    const stream = canvas.captureStream(30);
    // Route the sound into the recording only, so nothing plays out loud while it is processed
    try {
      audio = new AudioContext();
      // Not awaited: without a recent tap it may never resolve, and the picture must still record
      void audio.resume();
      const destination = audio.createMediaStreamDestination();
      audio.createMediaElementSource(element).connect(destination);
      destination.stream.getAudioTracks().forEach((track) => stream.addTrack(track));
    } catch {
      // A video without a sound track still records
    }

    const mimeType = VIDEO_TYPES.find((type) => MediaRecorder.isTypeSupported(type))!;
    const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 2_500_000, audioBitsPerSecond: 128_000 });
    const chunks: Blob[] = [];
    recorder.ondataavailable = (event) => { if (event.data.size > 0) chunks.push(event.data); };
    const stopped = new Promise<void>((resolve) => { recorder.onstop = () => resolve(); });

    const draw = () => {
      paint();
      onProgress(Math.min(1, element.currentTime / seconds));
      if (!element.ended && !element.paused) frame = requestAnimationFrame(draw);
    };
    const abort = () => element.pause();
    signal?.addEventListener("abort", abort);

    recorder.start(1000);
    try {
      await element.play();
    } catch (error) {
      recorder.stop();
      await stopped;
      if (error instanceof DOMException && error.name === "NotAllowedError") throw new NeedsTapError("Tap to add the watermark to your video.");
      throw new MediaError("This video can't be played here. Try an MP4 from your phone's camera.");
    }
    frame = requestAnimationFrame(draw);
    await new Promise<void>((resolve) => {
      element.addEventListener("ended", () => resolve(), { once: true });
      element.addEventListener("pause", () => resolve(), { once: true });
    });
    cancelAnimationFrame(frame);
    paint();
    recorder.stop();
    await stopped;
    stream.getTracks().forEach((track) => track.stop());
    signal?.removeEventListener("abort", abort);
    if (signal?.aborted) throw new MediaError("Cancelled.");
    if (!element.ended) throw new MediaError("Processing stopped. Keep this page open until the video is ready, then try again.");

    onProgress(1);
    const video = new Blob(chunks, { type: mimeType.split(";")[0] });
    if (video.size === 0) throw new MediaError("The video couldn't be prepared. Try again.");
    return { video, poster, seconds: Math.round(seconds * 10) / 10 };
  } finally {
    cancelAnimationFrame(frame);
    element.pause();
    element.removeAttribute("src");
    element.load();
    URL.revokeObjectURL(url);
    void audio?.close();
  }
};
