/** One row of the video service's participant report. Times are epoch milliseconds; duration is milliseconds in the call. */
export interface Participant {
  role: string;
  joinTime: number;
  leaveTime: number;
  duration: number;
}

export interface Attendance {
  expert: { seconds: number; firstAt: string | null; lastAt: string | null };
  requester: { seconds: number; firstAt: string | null; lastAt: string | null };
}

/**
 * Seconds in the call per side. A "host" row is the expert (VideoSDK's participant id is "<bookingId>-<role>", see videosdk.ts);
 * every other row is the booker, and rejoins add up.
 */
export function summarizeParticipants(rows: Participant[]): Attendance {
  const empty = () => ({ seconds: 0, first: Infinity, last: 0 });
  const acc = { expert: empty(), requester: empty() };
  for (const r of rows) {
    if (!Number.isFinite(r.duration) || !Number.isFinite(r.joinTime)) continue;
    const side = /^(presenter|host|co-?host)$/i.test(r.role) ? acc.expert : acc.requester;
    side.seconds += Math.max(0, Math.round(r.duration / 1000));
    side.first = Math.min(side.first, r.joinTime);
    side.last = Math.max(side.last, Number.isFinite(r.leaveTime) ? r.leaveTime : r.joinTime);
  }
  const out = (s: ReturnType<typeof empty>) => ({
    seconds: Math.min(s.seconds, 86400),
    firstAt: s.first === Infinity ? null : new Date(s.first).toISOString(),
    lastAt: s.last === 0 ? null : new Date(s.last).toISOString(),
  });
  return { expert: out(acc.expert), requester: out(acc.requester) };
}
