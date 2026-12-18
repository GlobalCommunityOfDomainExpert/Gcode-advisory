"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  CalendarClock,
  Camera,
  Hourglass,
  Video,
} from "lucide-react";
import { Button, ButtonLink } from "@/components/atoms";
import { RoomFrame, RoomPanel } from "./room-frame";
import { VideoSdkRoom } from "./videosdk-room";
import { DeviceCheck } from "./device-check";
import { useLocalMedia } from "@/lib/booking/use-local-media";
import { fmtTime } from "@/lib/booking/time";
import { ApiError } from "@/lib/api/client";
import { joinCall, type JoinAnswer } from "@/lib/api/call";

const MESSAGES: Record<string, string> = {
  not_configured: "Video calls aren’t switched on for this environment yet.",
  failed: "We couldn’t open the video room. Please try again in a minute.",
};

/**
 * The lobby for a video-service room: your own camera and microphone check, the session, the time, and one "Join now". The room is made on
 * the first press from either person. Before their time the server answers "early" (the booker is let in from the start, the expert 5 minutes
 * before it) and this screen waits and lets them in by itself.
 */
export function VideoLobby({
  title,
  who,
  when,
  endAt,
  slug,
  bookingId,
  backHref,
  role,
  name,
}: {
  /** The signed-in person's name, shown to the other side inside the room. */
  name: string;
  title: string;
  who: string;
  when: string;
  endAt: string;
  slug: string;
  bookingId: number;
  backHref: string;
  role: "expert" | "requester";
}) {
  const media = useLocalMedia();
  /** Set while the room is not open for this person yet (the booker: before the start; the expert: before 5 minutes ahead). */
  const [opensAt, setOpensAt] = useState<string | null>(null);
  const [phase, setPhase] = useState<"idle" | "joining" | "waiting">("idle");
  const waiting = useRef(false);
  useEffect(() => {
    waiting.current = phase === "waiting";
  }, [phase]);
  const [notice, setNotice] = useState<string | null>(null);
  const [vsdk, setVsdk] = useState<{ token: string; roomId: string } | null>(
    null,
  );

  /** One try. Returns true when there is nothing more to try (in, or a real problem); false to keep waiting. */
  const attempt = useCallback(async (): Promise<boolean> => {
    let answer: JoinAnswer;
    try {
      answer = await joinCall(slug);
    } catch (err) {
      // A busy moment on our side is not the end of the wait: someone already waiting keeps waiting and the next try goes through.
      if (err instanceof ApiError && err.status === 429 && waiting.current) return false;
      setNotice(err instanceof ApiError ? err.message : MESSAGES.failed);
      setPhase("idle");
      return true;
    }
    if (answer.kind === "room") {
      setVsdk({ token: answer.token, roomId: answer.roomId });
      return true;
    }
    // the stand-in room (LOCAL) is our own page
    if (answer.kind === "link") {
      window.location.assign(answer.url);
      return true;
    }
    if (answer.reason === "early") {
      setOpensAt(answer.opensAt ?? null);
      setPhase("waiting");
      setNotice(null);
      return false;
    }
    setNotice(MESSAGES[answer.reason] ?? MESSAGES.failed);
    setPhase("idle");
    return true;
  }, [slug]);

  async function start() {
    setPhase("joining");
    setNotice(null);
    await attempt();
  }

  // Not open yet (known time): no polling at all, one try the moment it opens.
  useEffect(() => {
    if (phase !== "waiting" || !opensAt || vsdk) return;
    const t = setTimeout(() => void attempt(), Math.max(0, new Date(opensAt).getTime() - Date.now()) + 500);
    return () => clearTimeout(t);
  }, [phase, opensAt, vsdk, attempt]);

  // the room takes over the camera and microphone: release them here
  const inRoom = !!vsdk;
  const stopMedia = media.stop;
  useEffect(() => {
    if (inRoom) stopMedia();
  }, [inRoom, stopMedia]);

  if (vsdk)
    return (
      <VideoSdkRoom
        token={vsdk.token}
        roomId={vsdk.roomId}
        name={name}
        title={title}
        who={who}
        endAt={endAt}
        slug={slug}
        bookingId={bookingId}
        backHref={backHref}
        role={role}
      />
    );

  return (
    <RoomFrame title={title} who={who}>
      <RoomPanel>
        <DeviceCheck media={media} name={name} />
        {phase === "waiting" ? (
          <div role="status" className="space-y-4">
            <span className="grid size-12 place-items-center rounded-full bg-white/10">
              <Hourglass className="size-5 animate-pulse" aria-hidden="true" />
            </span>
            <p className="text-small font-bold tracking-widest text-white/60 uppercase">
              Not open yet
            </p>
            <h1 className="text-heading font-extrabold">
              {opensAt ? `The room opens at ${fmtTime(opensAt)}` : "The room isn’t open yet"}
            </h1>
            <p className="text-body text-white/70">
              {role === "expert"
                ? "You can go in five minutes before the start. Check your camera and microphone above; this page lets you in by itself."
                : "You can go in when the session starts. Check your camera and microphone above; this page lets you in by itself."}
            </p>
            <p className="text-small text-white/60">
              {title} · {when}
            </p>
          </div>
        ) : (
          <>
            <p className="text-small font-bold tracking-widest text-white/60 uppercase">
              Ready to join?
            </p>
            <h1 className="text-heading font-extrabold">{title}</h1>
            <p className="text-body text-white/70">with {who}</p>
            <ul className="text-small divide-y divide-white/10 rounded-lg border border-white/10 bg-white/5">
              <li className="flex items-center gap-3 px-4 py-3">
                <CalendarClock
                  className="size-4 shrink-0 text-white/60"
                  aria-hidden="true"
                />
                <span className="text-white/60">When</span>
                <span className="ml-auto text-right font-medium">{when}</span>
              </li>
              <li className="flex items-center gap-3 px-4 py-3">
                <Camera
                  className="size-4 shrink-0 text-white/60"
                  aria-hidden="true"
                />
                <span className="text-white/60">Camera and mic</span>
                <span className="ml-auto text-right font-medium">
                  Check them above
                </span>
              </li>
            </ul>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Button
                variant="light"
                loading={phase === "joining"}
                onClick={start}
              >
                <Video className="size-4" aria-hidden="true" /> Join now
              </Button>
              <ButtonLink href={backHref} variant="onDark" size="sm">
                <ArrowLeft className="size-4" aria-hidden="true" /> Back to My
                Bookings
              </ButtonLink>
            </div>
            {notice && (
              <p role="status" className="text-small text-white">
                {notice}
              </p>
            )}
          </>
        )}
        {phase === "waiting" && (
          <div>
            <ButtonLink href={backHref} variant="onDark" size="sm">
              <ArrowLeft className="size-4" aria-hidden="true" /> Back to My
              Bookings
            </ButtonLink>
          </div>
        )}
      </RoomPanel>
    </RoomFrame>
  );
}
