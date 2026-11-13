import { useEffect, useRef, useState } from "react";
import { Camera, Loader2, RotateCcw, Send, Square, Video } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { canRecordLiveVideo, openCamera, recordClip, snapPhoto, type Recording } from "@/lib/liveCamera";
import { LIVE_VIDEO_SECONDS } from "@/lib/wavechat";

export interface LiveCapture {
  blob: Blob;
  type: "image" | "video";
  seconds?: number;
}

interface LiveLookCameraProps {
  open: boolean;
  minutesLeft: number;
  sending: boolean;
  onClose: () => void;
  onSend: (capture: LiveCapture) => void;
}

type Mode = "image" | "video";

/** Full camera for answering "Show me the car now": take a photo or a clip, check it, send it. */
export const LiveLookCamera = ({ open, minutesLeft, sending, onClose, onSend }: LiveLookCameraProps) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recordingRef = useRef<Recording | null>(null);
  const [mode, setMode] = useState<Mode>("image");
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [recordingFor, setRecordingFor] = useState<number | null>(null);
  const [capture, setCapture] = useState<(LiveCapture & { url: string }) | null>(null);
  const videoAllowed = canRecordLiveVideo();

  const stopCamera = () => {
    recordingRef.current?.stop();
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    setReady(false);
  };

  const startCamera = async () => {
    setError(null);
    try {
      const stream = await openCamera();
      streamRef.current = stream;
      const video = videoRef.current;
      if (video) {
        video.srcObject = stream;
        await video.play().catch(() => undefined);
      }
      setReady(true);
    } catch (problem) {
      setError((problem as Error).message);
    }
  };

  useEffect(() => {
    if (!open) return;
    setCapture(null);
    setError(null);
    void startCamera();
    return stopCamera;
  }, [open]);

  // Preview links are freed when replaced or closed
  useEffect(() => () => { if (capture) URL.revokeObjectURL(capture.url); }, [capture]);

  const takePhoto = async () => {
    if (!videoRef.current) return;
    try {
      const blob = await snapPhoto(videoRef.current);
      setCapture({ blob, type: "image", url: URL.createObjectURL(blob) });
    } catch (problem) {
      setError((problem as Error).message);
    }
  };

  const startClip = () => {
    if (!videoRef.current || !streamRef.current) return;
    try {
      const recording = recordClip(videoRef.current, streamRef.current, setRecordingFor);
      recordingRef.current = recording;
      setRecordingFor(0);
      recording.done
        .then(({ video, seconds }) => setCapture({ blob: video, type: "video", seconds, url: URL.createObjectURL(video) }))
        .catch((problem: Error) => setError(problem.message))
        .finally(() => {
          recordingRef.current = null;
          setRecordingFor(null);
        });
    } catch (problem) {
      setError((problem as Error).message);
    }
  };

  const close = () => {
    if (sending) return;
    setCapture(null);
    onClose();
  };

  const recording = recordingFor !== null;

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) close(); }}>
      <DialogContent className="max-h-[100dvh] max-w-lg overflow-y-auto p-4 sm:p-6">
        <DialogHeader>
          <DialogTitle>Show the car now</DialogTitle>
          <DialogDescription>
            Take it now with this camera. It's stamped LIVE with today's date and time. {minutesLeft} min left to reply.
          </DialogDescription>
        </DialogHeader>

        {!capture && (
          <div className="flex gap-2" role="radiogroup" aria-label="Photo or video">
            <Button type="button" size="sm" variant={mode === "image" ? "default" : "outline"} role="radio" aria-checked={mode === "image"} disabled={recording} onClick={() => setMode("image")}>
              <Camera className="mr-1.5 h-4 w-4" />Photo
            </Button>
            {videoAllowed && (
              <Button type="button" size="sm" variant={mode === "video" ? "default" : "outline"} role="radio" aria-checked={mode === "video"} disabled={recording} onClick={() => setMode("video")}>
                <Video className="mr-1.5 h-4 w-4" />Video, up to {LIVE_VIDEO_SECONDS}s
              </Button>
            )}
          </div>
        )}

        <div className="relative overflow-hidden rounded-xl bg-black">
          {/* The live preview stays mounted so the camera keeps running behind the review */}
          <video ref={videoRef} playsInline muted className={`aspect-video w-full object-cover ${capture ? "hidden" : ""}`} aria-label="Camera" />
          {capture?.type === "image" && <img src={capture.url} alt="Live photo to send" className="w-full" />}
          {capture?.type === "video" && <video src={capture.url} controls playsInline className="aspect-video w-full" aria-label="Live video to send" />}
          {!ready && !error && !capture && (
            <div className="absolute inset-0 flex items-center justify-center text-sm text-white">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />Opening the camera…
            </div>
          )}
          {recording && (
            <p className="absolute left-3 top-3 flex items-center gap-1.5 rounded-full bg-red-600 px-2.5 py-1 text-xs font-bold text-white">
              <span className="h-2 w-2 animate-pulse rounded-full bg-white" />
              {Math.floor(recordingFor)}s / {LIVE_VIDEO_SECONDS}s
            </p>
          )}
        </div>

        {error && (
          <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive" role="alert">
            {error}
            {!ready && (
              <Button type="button" size="sm" variant="outline" className="mt-2 block" onClick={() => void startCamera()}>Try again</Button>
            )}
          </div>
        )}

        {capture ? (
          <div className="flex gap-2">
            <Button type="button" variant="outline" disabled={sending} onClick={() => setCapture(null)}>
              <RotateCcw className="mr-1.5 h-4 w-4" />Retake
            </Button>
            <Button type="button" className="flex-1" disabled={sending} onClick={() => onSend(capture)}>
              {sending ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Send className="mr-1.5 h-4 w-4" />}
              {sending ? "Sending…" : `Send live ${capture.type === "image" ? "photo" : "video"}`}
            </Button>
          </div>
        ) : mode === "image" ? (
          <Button type="button" disabled={!ready} onClick={() => void takePhoto()}>
            <Camera className="mr-1.5 h-4 w-4" />Take photo
          </Button>
        ) : recording ? (
          <Button type="button" variant="destructive" onClick={() => recordingRef.current?.stop()}>
            <Square className="mr-1.5 h-4 w-4" />Stop
          </Button>
        ) : (
          <Button type="button" disabled={!ready} onClick={startClip}>
            <Video className="mr-1.5 h-4 w-4" />Start recording
          </Button>
        )}
      </DialogContent>
    </Dialog>
  );
};
