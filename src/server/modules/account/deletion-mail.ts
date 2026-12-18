import "server-only";
import { mailerOn, sendMail } from "@/lib/server/mailer";
import { standalone } from "../../db/transaction";
import { farewell, type Deleted } from "./deletion";

/**
 * Sends the cancellation emails after the deletion is saved: the other person's notification for each cancelled session,
 * and one summary to the person who left. A failed email never undoes the deletion; without a mailer they stay PENDING.
 */
export async function sendDeletionMails(d: Deleted): Promise<void> {
  if (!mailerOn()) return console.warn("[account:delete] no mailer configured: cancellation emails not sent");
  const db = await standalone();
  for (const s of d.sessions) {
    const { rows } = await db.query<{ id: number; email: string; title: string; body: string | null; link: string | null }>(
      `SELECT n.id, u.email, n.title, n.body, n.link FROM gcode_notifications n JOIN gcode_users u ON u.user_id = n.user_id
        WHERE n.booking_id = :id AND n.type IN ('CANCELLED_BY_EXPERT', 'CANCELLED_BY_REQUESTER') AND n.email_status = 'PENDING'`,
      { id: s.bookingId },
    );
    for (const n of rows) {
      let error: string | null = null;
      try {
        await sendMail(n.email, n.title, [...(n.body ?? "").split("\n\n").filter(Boolean), ...(n.link ? [n.link] : [])]);
      } catch (err) {
        error = (err as Error).message.slice(0, 500);
        console.error("[account:delete:mail]", error.split("\n")[0]);
      }
      await db.execute("UPDATE gcode_notifications SET email_status = :status, email_error = :error WHERE id = :id", {
        status: error === null ? "SENT" : "FAILED",
        error,
        id: n.id,
      });
    }
  }
  try {
    await sendMail(d.email, "Your GCODE account has been deleted", farewell(d));
  } catch (err) {
    console.error("[account:delete:mail]", (err as Error).message.split("\n")[0]);
  }
}
