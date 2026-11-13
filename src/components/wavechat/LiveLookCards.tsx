import type { ReactNode } from "react";
import { Camera, Radio } from "lucide-react";
import { Button } from "@/components/ui/button";
import { liveMinutesLeft, liveReplyLabel, liveRequestState, type ChatRole } from "@/lib/wavechat";
import type { ChatMessage } from "@/services/wavechat";

const clock = (iso: string) =>
  new Date(iso).toLocaleString("en-NG", { timeZone: "Africa/Lagos", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

/** The buyer's "Show me the car now" request, with the seller's button to answer it. */
export const LiveRequestCard = ({ message, role, now, onAnswer }: { message: ChatMessage; role: ChatRole; now: Date; onAnswer: () => void }) => {
  const state = liveRequestState(message, now);
  const left = liveMinutesLeft(message.createdAt, now);
  return (
    <div className="w-full max-w-sm rounded-2xl border-2 border-red-500/50 bg-card p-4 shadow-sm">
      <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-red-600">
        <Radio className="h-4 w-4" />
        Show me the car now
      </p>
      <p className="mt-1 text-sm">
        {role === "buyer"
          ? "You asked to see the car as it is right now."
          : "The buyer wants to see the car as it is right now. Take a photo or a short video with the live camera."}
      </p>
      <p className={`mt-2 text-sm font-semibold ${state === "expired" ? "text-muted-foreground" : state === "answered" ? "text-primary" : ""}`}>
        {state === "answered"
          ? "Answered"
          : state === "expired"
            ? "No live look within 30 minutes"
            : role === "buyer"
              ? `Waiting for the seller · ${left} min left`
              : `${left} min left to reply`}
      </p>
      {state === "open" && role === "seller" && (
        <Button size="sm" className="mt-3" onClick={onAnswer}>
          <Camera className="mr-1.5 h-4 w-4" />Open live camera
        </Button>
      )}
    </div>
  );
};

/** The seller's answer: the picture or clip, with the times the server recorded. */
export const LiveLookCard = ({ message, mine, media }: { message: ChatMessage; mine: boolean; media: ReactNode }) => {
  const seconds = Number(message.payload?.reply_seconds);
  const uploaded = typeof message.payload?.uploaded_at === "string" ? message.payload.uploaded_at : message.createdAt;
  return (
    <div className="w-full max-w-sm overflow-hidden rounded-2xl border-2 border-red-500/50 bg-card shadow-sm">
      <div className="bg-black">{media}</div>
      <div className="p-3">
        <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-red-600">
          <Radio className="h-4 w-4" />
          {mine ? "Your live look" : "Live look"}
        </p>
        <p className="mt-1 text-sm">
          Taken with the Motorcars live camera, {liveReplyLabel(seconds)}.
        </p>
        <p className="mt-1 text-xs text-muted-foreground">Received by Motorcars on {clock(uploaded)}.</p>
      </div>
    </div>
  );
};
