import type { NotificationItem, NotificationPrefs } from "./notifications.schemas";
import type { NotificationRow, PrefsRow } from "./notifications.repository";

/** The bell's one line: the first paragraph after the greeting, at most 140 characters (counted as the database does). */
export function previewText(body: string | null): string | null {
  if (body === null) return null;
  const paragraph = body.replace(/^Hello [^\n]*,\n\n/, "").split("\n\n")[0];
  const chars = Array.from(paragraph);
  return chars.length > 140 ? `${chars.slice(0, 137).join("")}...` : paragraph;
}

export function toItem(r: NotificationRow): NotificationItem {
  return {
    id: r.id,
    type: r.type,
    title: r.title,
    text: previewText(r.body) as string,
    // a path inside the app
    link: (r.link === null ? null : r.link.replace(/^https?:\/\/[^/]+/, "")) as string,
    createdAt: r.created_at,
    unread: r.unread === 1,
  };
}

const hhmm = (min: number) => `${String(Math.trunc(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
export const toMinutes = (v: string) => Number(v.slice(0, 2)) * 60 + Number(v.slice(3, 5));

/** No row means the defaults: everything on, no quiet hours (22:00 to 07:00 when switched on). */
export const DEFAULT_PREFS: PrefsRow = { email_on: "Y", in_app_on: "Y", quiet_on: "N", quiet_from_min: 1320, quiet_to_min: 420 };

export function toPrefs(r: PrefsRow | null): NotificationPrefs {
  const p = r ?? DEFAULT_PREFS;
  return {
    emailOn: p.email_on === "Y",
    inAppOn: p.in_app_on === "Y",
    quietOn: p.quiet_on === "Y",
    quietFrom: hhmm(p.quiet_from_min),
    quietTo: hhmm(p.quiet_to_min),
  };
}
