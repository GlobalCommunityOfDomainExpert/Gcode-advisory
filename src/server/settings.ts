// App settings come from the environment. GCODE_APP_SECRETS is not read.

/** A trimmed setting, or null when unset or blank. */
export function setting(name: "PAYMENT_GATEWAY" | "MEETING_PROVIDER" | "SITE_URL" | "PROFILE_PHOTO_BASE_URL"): string | null {
  return process.env[name]?.trim() || null;
}

/** PAYMENTS_ENABLED=Y turns paid sessions on. */
export const paymentsEnabled = (): boolean => process.env.PAYMENTS_ENABLED?.trim().toUpperCase() === "Y";

/** An expert can take paid sessions once payments are on and they have a payout account (was GCODE_CAN_TAKE_PAID). */
export const canTakePaidSql = (userIdColumn: string): string =>
  paymentsEnabled() ? `EXISTS (SELECT 1 FROM gcode_payout_accounts pa WHERE pa.user_id = ${userIdColumn})` : "1 = 0";
