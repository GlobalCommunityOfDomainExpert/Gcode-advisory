import { z } from "zod";

// The API contract for the bell and notification settings, shared with the browser (no server imports here).
export type { NotificationItem, NotificationList, NotificationPrefs } from "../../../lib/notifications/types";

export const QUIET_TIME = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;

// POST /api/v1/notifications/read: { id } marks one, {} (or id null) marks all. Only ever the caller's own.
export const markReadSchema = z.object({
  id: z.coerce.number().int().min(1).max(Number.MAX_SAFE_INTEGER).nullish(),
});

export type MarkReadBody = z.infer<typeof markReadSchema>;

const onOff = z.boolean({ error: "Settings must be on or off." });
const quietTime = z
  .string({ error: "Choose a time for quiet hours." })
  .regex(QUIET_TIME, "Choose a time for quiet hours.");

// PUT /api/v1/notifications/prefs: any subset of the five settings; the rest keep their value.
export const savePrefsSchema = z.object({
  emailOn: onOff.optional(),
  inAppOn: onOff.optional(),
  quietOn: onOff.optional(),
  quietFrom: quietTime.optional(),
  quietTo: quietTime.optional(),
});

export type SavePrefsBody = z.infer<typeof savePrefsSchema>;
