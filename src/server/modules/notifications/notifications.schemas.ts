// The API contract for the bell and notification settings, shared with the browser (no server imports here).
export type { NotificationItem, NotificationList, NotificationPrefs } from "../../../lib/notifications/types";

export const QUIET_TIME = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
