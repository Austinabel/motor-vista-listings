import { useEffect, useRef, useState, type DragEvent } from "react";
import { ChevronLeft, ChevronRight, Images, ImagePlus, Loader2, Star, Video, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { moveItem } from "@/lib/media";
import {
  MAX_VIDEO_SECONDS, MediaError, NeedsTapError, canWatermarkVideo, videoSeconds, watermarkPhoto, watermarkVideo,
} from "@/lib/watermark";

export interface PickedPhoto {
  id: string;
  /** Watermarked JPEG, ready to upload */
  blob: Blob;
  preview: string;
}

/** A listing shows either photos or a video, never both. */
export type MediaKind = "photos" | "video";

export interface PickedVideo {
  blob: Blob;
  poster: Blob;
  seconds: number;
  preview: string;
  posterPreview: string;
}

interface MediaPickerProps {
  /** null until the seller chooses */
  kind: MediaKind | null;
  onKindChange: (kind: MediaKind) => void;
  photos: PickedPhoto[];
  onPhotosChange: (photos: PickedPhoto[]) => void;
  video: PickedVideo | null;
  onVideoChange: (video: PickedVideo | null) => void;
  /** Tells the form a video is still being prepared, so it isn't submitted half-done */
  onBusyChange?: (busy: boolean) => void;
  maxPhotos: number;
}

const MAX_VIDEO_UPLOAD = 45 * 1024 * 1024;

/**
 * Photos and a walk-around video for a listing. Everything is watermarked on the device as it's added.
 * The first photo is always the primary one; sellers reorder by dragging, by the arrows, or by the star.
 */
export const MediaPicker = ({ kind, onKindChange, photos, onPhotosChange, video, onVideoChange, onBusyChange, maxPhotos }: MediaPickerProps) => {
  const photoInput = useRef<HTMLInputElement>(null);
  const videoInput = useRef<HTMLInputElement>(null);
  const [preparing, setPreparing] = useState<{ done: number; total: number } | null>(null);
  const [videoProgress, setVideoProgress] = useState<number | null>(null);
  const [videoProblem, setVideoProblem] = useState<{ message: string; retry: File | null } | null>(null);
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const cancelVideo = useRef<AbortController | null>(null);
  // Latest photos, so photos prepared one by one are added to what's there now
  const photosRef = useRef(photos);
  photosRef.current = photos;

  useEffect(() => onBusyChange?.(videoProgress !== null || preparing !== null), [videoProgress, preparing, onBusyChange]);
  useEffect(() => () => cancelVideo.current?.abort(), []);

  const addPhotos = async (files: File[]) => {
    const room = maxPhotos - photosRef.current.length;
    if (room <= 0) {
      toast.error(`You can add up to ${maxPhotos} photos.`);
      return;
    }
    if (files.length > room) toast.error(`Only the first ${room} of those photos were added. The limit is ${maxPhotos}.`);
    const chosen = files.slice(0, room);
    setPreparing({ done: 0, total: chosen.length });
    for (const [index, file] of chosen.entries()) {
      try {
        const blob = await watermarkPhoto(file);
        const photo = { id: crypto.randomUUID(), blob, preview: URL.createObjectURL(blob) };
        onPhotosChange([...photosRef.current, photo]);
        photosRef.current = [...photosRef.current, photo];
      } catch (error) {
        toast.error(`${file.name}: ${error instanceof MediaError ? error.message : "this photo couldn't be prepared."}`);
      }
      setPreparing({ done: index + 1, total: chosen.length });
    }
    setPreparing(null);
  };

  const move = (from: number, to: number) => onPhotosChange(moveItem(photos, from, to));

  const remove = (index: number) => {
    URL.revokeObjectURL(photos[index].preview);
    onPhotosChange(photos.filter((_, i) => i !== index));
  };

  const addVideo = async (file: File) => {
    setVideoProblem(null);
    if (!canWatermarkVideo()) {
      setVideoProblem({ message: "This browser can't add the watermark to videos. Use Chrome, Edge or Safari.", retry: null });
      return;
    }
    try {
      const length = await videoSeconds(file);
      if (length > MAX_VIDEO_SECONDS + 0.5) {
        setVideoProblem({ message: `This video is ${Math.round(length)} seconds long. Videos can be up to 1 minute, so trim it on your phone and add it again.`, retry: null });
        return;
      }
    } catch (error) {
      setVideoProblem({ message: error instanceof MediaError ? error.message : "This video can't be read.", retry: null });
      return;
    }

    const controller = new AbortController();
    cancelVideo.current = controller;
    setVideoProgress(0);
    try {
      const result = await watermarkVideo(file, setVideoProgress, controller.signal);
      if (result.video.size > MAX_VIDEO_UPLOAD) {
        setVideoProblem({ message: "Even after preparing, this video is too large. Try a shorter clip.", retry: null });
        return;
      }
      if (video) {
        URL.revokeObjectURL(video.preview);
        URL.revokeObjectURL(video.posterPreview);
      }
      onVideoChange({ ...result, blob: result.video, preview: URL.createObjectURL(result.video), posterPreview: URL.createObjectURL(result.poster) });
    } catch (error) {
      if (controller.signal.aborted) return;
      setVideoProblem({
        message: error instanceof MediaError ? error.message : "The video couldn't be prepared. Try again.",
        retry: error instanceof NeedsTapError ? file : null,
      });
    } finally {
      cancelVideo.current = null;
      setVideoProgress(null);
    }
  };

  const removeVideo = () => {
    if (video) {
      URL.revokeObjectURL(video.preview);
      URL.revokeObjectURL(video.posterPreview);
    }
    onVideoChange(null);
  };

  const onDrop = (event: DragEvent, to: number) => {
    event.preventDefault();
    if (dragFrom !== null && dragFrom !== to) move(dragFrom, to);
    setDragFrom(null);
  };

  const busy = videoProgress !== null || preparing !== null;
  const choice = (value: MediaKind, Icon: typeof Images, title: string, detail: string) => {
    const chosen = kind === value;
    return (
      <label
        className={`flex cursor-pointer items-center gap-3 rounded-xl border-2 p-4 transition ${
          chosen ? "border-lime-500 bg-lime-50 dark:bg-lime-950/30" : "border-border hover:bg-muted/50"
        } ${busy ? "pointer-events-none opacity-60" : ""}`}
      >
        <input type="radio" name="listing-media" value={value} checked={chosen} disabled={busy} onChange={() => onKindChange(value)} className="sr-only" />
        <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${chosen ? "bg-lime-500 text-lime-950" : "bg-muted text-muted-foreground"}`}>
          <Icon className="h-5 w-5" />
        </span>
        <span>
          <span className="block font-semibold">{title}</span>
          <span className="block text-sm text-muted-foreground">{detail}</span>
        </span>
      </label>
    );
  };

  return (
    <div className="space-y-6">
      <fieldset>
        <legend className="mb-2 text-sm text-muted-foreground">Show buyers this car with photos or with a video. Choose one.</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          {choice("photos", Images, "Photos", `Up to ${maxPhotos} photos`)}
          {choice("video", Video, "Video", "One video, up to 1 minute")}
        </div>
      </fieldset>

      {/* Photos */}
      {kind === "photos" && (
      <div>
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <p className="font-medium">Photos <span className="text-sm font-normal text-muted-foreground">({photos.length} of {maxPhotos})</span></p>
            <p className="text-sm text-muted-foreground">The first photo is the primary photo buyers see first. Tap the star to make a photo primary, or drag photos to reorder them.</p>
          </div>
          <Button type="button" variant="outline" disabled={preparing !== null || photos.length >= maxPhotos} onClick={() => photoInput.current?.click()}>
            <ImagePlus className="mr-2 h-4 w-4" /> Add photos
          </Button>
        </div>
        <input
          ref={photoInput}
          type="file"
          multiple
          accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
          className="hidden"
          onChange={(event) => {
            void addPhotos(Array.from(event.target.files ?? []));
            event.target.value = "";
          }}
        />
        {preparing && (
          <p className="mt-2 flex items-center gap-2 text-sm text-muted-foreground" aria-live="polite">
            <Loader2 className="h-4 w-4 animate-spin" /> Adding the Motorcars.ng watermark: {preparing.done} of {preparing.total} photos ready
          </p>
        )}

        {photos.length > 0 ? (
          <ol className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
            {photos.map((photo, index) => {
              const primary = index === 0;
              return (
                <li
                  key={photo.id}
                  draggable
                  onDragStart={() => setDragFrom(index)}
                  onDragOver={(event) => event.preventDefault()}
                  onDrop={(event) => onDrop(event, index)}
                  onDragEnd={() => setDragFrom(null)}
                  className={`relative overflow-hidden rounded-xl bg-muted ${
                    primary ? "border-4 border-lime-500 sm:col-span-2 sm:row-span-2" : "border-2 border-lime-300/80"
                  } ${dragFrom === index ? "opacity-50" : ""} cursor-grab active:cursor-grabbing`}
                >
                  <img src={photo.preview} alt={`Photo ${index + 1}${primary ? ", primary" : ""}`} className="aspect-[4/3] h-full w-full object-cover" />
                  <span className={`absolute left-2 top-2 rounded-full px-2 py-0.5 text-xs font-bold ${primary ? "bg-lime-500 text-lime-950" : "bg-black/60 text-white"}`}>
                    {primary ? "1 · Primary" : index + 1}
                  </span>
                  <button type="button" onClick={() => remove(index)} aria-label={`Remove photo ${index + 1}`}
                    className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/80">
                    <X className="h-4 w-4" />
                  </button>
                  <div className="absolute inset-x-0 bottom-0 flex items-center justify-between bg-gradient-to-t from-black/70 to-transparent p-1.5">
                    <button type="button" disabled={index === 0} onClick={() => move(index, index - 1)} aria-label={`Move photo ${index + 1} earlier`}
                      className="flex h-8 w-8 items-center justify-center rounded-full text-white hover:bg-white/20 disabled:opacity-30">
                      <ChevronLeft className="h-5 w-5" />
                    </button>
                    <button type="button" disabled={primary} onClick={() => move(index, 0)}
                      aria-label={primary ? "This is the primary photo" : `Make photo ${index + 1} the primary photo`}
                      title={primary ? "Primary photo" : "Make primary"}
                      className="flex h-8 w-8 items-center justify-center rounded-full text-white hover:bg-white/20 disabled:hover:bg-transparent">
                      <Star className={`h-5 w-5 ${primary ? "fill-lime-400 text-lime-400" : ""}`} />
                    </button>
                    <button type="button" disabled={index === photos.length - 1} onClick={() => move(index, index + 1)} aria-label={`Move photo ${index + 1} later`}
                      className="flex h-8 w-8 items-center justify-center rounded-full text-white hover:bg-white/20 disabled:opacity-30">
                      <ChevronRight className="h-5 w-5" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ol>
        ) : (
          <button type="button" onClick={() => photoInput.current?.click()} disabled={preparing !== null}
            className="mt-3 flex w-full flex-col items-center gap-2 rounded-xl border-2 border-dashed border-border p-8 text-center text-muted-foreground hover:bg-muted/50">
            <ImagePlus className="h-10 w-10" />
            <span className="font-medium text-foreground">Add up to {maxPhotos} photos</span>
            <span className="text-sm">JPEG, PNG or WebP. Each one gets the Motorcars.ng watermark.</span>
          </button>
        )}
      </div>

      )}

      {/* Video */}
      {kind === "video" && (
      <div>
        <p className="font-medium">Walk-around video <span className="text-sm font-normal text-muted-foreground">(up to 1 minute)</span></p>
        <p className="text-sm text-muted-foreground">Walk around the car, then show the inside, the dashboard with the engine running, and the mileage.</p>
        <input
          ref={videoInput}
          type="file"
          accept="video/mp4,video/quicktime,video/webm,video/*"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void addVideo(file);
            event.target.value = "";
          }}
        />

        {videoProgress !== null ? (
          <div className="mt-3 rounded-xl border-2 border-lime-300/80 p-4" aria-live="polite">
            <p className="flex items-center gap-2 text-sm font-medium"><Loader2 className="h-4 w-4 animate-spin" /> Adding the Motorcars.ng watermark: {Math.round(videoProgress * 100)}%</p>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted">
              <div className="h-full rounded-full bg-lime-500 transition-[width]" style={{ width: `${Math.round(videoProgress * 100)}%` }} />
            </div>
            <p className="mt-2 text-xs text-muted-foreground">This takes as long as the video. Keep this page open and on screen until it's ready.</p>
            <Button type="button" variant="ghost" size="sm" className="mt-1" onClick={() => cancelVideo.current?.abort()}>Cancel</Button>
          </div>
        ) : video ? (
          <div className="relative mt-3 overflow-hidden rounded-xl border-4 border-lime-500 bg-black">
            <video src={video.preview} poster={video.posterPreview} controls playsInline className="aspect-video w-full" />
            <span className="absolute left-2 top-2 rounded-full bg-lime-500 px-2 py-0.5 text-xs font-bold text-lime-950">Video · {Math.round(video.seconds)}s</span>
            <button type="button" onClick={removeVideo} aria-label="Remove video"
              className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/80">
              <X className="h-4 w-4" />
            </button>
          </div>
        ) : (
          <button type="button" onClick={() => videoInput.current?.click()}
            className="mt-3 flex w-full flex-col items-center gap-2 rounded-xl border-2 border-dashed border-border p-6 text-center text-muted-foreground hover:bg-muted/50">
            <Video className="h-9 w-9" />
            <span className="font-medium text-foreground">Add a video</span>
            <span className="text-sm">Up to 1 minute. It gets the Motorcars.ng watermark too.</span>
          </button>
        )}

        {videoProblem && (
          <div className="mt-2 rounded-lg bg-destructive/10 p-3 text-sm text-destructive" role="alert">
            {videoProblem.message}
            {videoProblem.retry && (
              <Button type="button" size="sm" className="ml-2" onClick={() => { const file = videoProblem.retry; if (file) void addVideo(file); }}>
                Add watermark to video
              </Button>
            )}
          </div>
        )}
      </div>
      )}
    </div>
  );
};
