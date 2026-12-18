import { todayIst, addDays } from "../slots/slots.rules";
import { checkServerKey, conflict, count, forbidden, HOLD_DAYS, invalid, iso, DAY, missing, text, trim, type Body, type Tx } from "../booking/core";

// GCODE_PAYOUT_API: what an expert has earned, where it goes, and the weekly transfer. The Next server talks to
// the gateway; only a masked label and the gateway's beneficiary id are ever stored.

const MIN_MINOR = 10_000;

const paymentsEnabled = async (db: Tx) => (await count(db, "SELECT gcode_payments_enabled() AS n", {})) === 1;

async function requireExpert(db: Tx, userId: string): Promise<void> {
  const n = await count(
    db,
    "SELECT COUNT(*) AS n FROM gcode_users u JOIN gcode_roles ro ON ro.role_id = u.role_id AND ro.role_name = 'EXPERT' WHERE u.user_id = :userId::numeric",
    { userId },
  );
  if (!n) throw forbidden("Payouts are for experts");
}

interface Account {
  user_id: string;
  method: "UPI" | "BANK";
  holder_name: string;
  beneficiary_id: string;
  upi_masked: string | null;
  account_last4: string | null;
  ifsc: string | null;
}

export async function account(db: Tx, userId: string) {
  await requireExpert(db, userId);
  const a = await db.queryOne<Account & Record<string, unknown>>(
    "SELECT method, holder_name, upi_masked, account_last4, ifsc FROM gcode_payout_accounts WHERE user_id = :userId::numeric",
    { userId },
  );
  const head = { hasAccount: !!a, paymentsEnabled: await paymentsEnabled(db) };
  return a ? { ...head, method: a.method, holderName: a.holder_name, upiMasked: a.upi_masked, accountLast4: a.account_last4, ifsc: a.ifsc } : head;
}

export async function saveAccount(db: Tx, userId: string, serverKey: string | undefined, body: Body) {
  checkServerKey("PAYMENT_SERVER_KEY", serverKey);
  await requireExpert(db, userId);
  const method = trim(text(body, "method"))?.toUpperCase();
  const name = trim(text(body, "holderName"));
  const beneficiary = trim(text(body, "beneficiaryId"));
  if (method !== undefined && method !== "UPI" && method !== "BANK") throw invalid("Choose UPI or bank account");
  if (name === null || name.length < 2 || name.length > 120) throw invalid("Enter the account holder's name");
  if (beneficiary === null || !/^[A-Za-z0-9_-]{3,50}$/.test(beneficiary)) throw invalid("The payout account could not be registered");
  let upi: string | null = null;
  let last4: string | null = null;
  let ifsc: string | null = null;
  if (method === "UPI") {
    upi = trim(text(body, "upiMasked"));
    if (upi === null || upi.length > 100 || upi.indexOf("@") < 1 || !upi.includes("*")) throw invalid("A masked UPI id is needed");
  } else {
    last4 = trim(text(body, "accountLast4"));
    ifsc = trim(text(body, "ifsc"))?.toUpperCase() ?? null;
    if (last4 === null || !/^[0-9]{4}$/.test(last4)) throw invalid("The last 4 digits of the account are needed");
    if (ifsc === null || !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) throw invalid("The IFSC code looks like HDFC0001234");
  }
  if (method === undefined) throw invalid("Choose UPI or bank account");
  await db.execute(
    `INSERT INTO gcode_payout_accounts (user_id, method, holder_name, beneficiary_id, upi_masked, account_last4, ifsc)
     VALUES (:userId::numeric, :method, :name, :beneficiary, :upi, :last4, :ifsc)
     ON CONFLICT (user_id) DO UPDATE SET method = excluded.method, holder_name = excluded.holder_name, beneficiary_id = excluded.beneficiary_id,
       upi_masked = excluded.upi_masked, account_last4 = excluded.account_last4, ifsc = excluded.ifsc, updated_at = now()`,
    { userId, method, name, beneficiary, upi, last4, ifsc },
  );
  return account(db, userId);
}

const OPEN = "SELECT COALESCE(SUM(amount_minor), 0) AS n FROM gcode_payouts WHERE user_id = :userId::numeric AND status IN ('REQUESTED', 'PROCESSING')";

const payable = (db: Tx, userId: string) =>
  count(db, "SELECT COALESCE(SUM(amount_minor), 0) AS n FROM gcode_ledger WHERE user_id = :userId::numeric AND type IN ('RELEASED', 'PAYOUT')", { userId });

export async function earnings(db: Tx, userId: string) {
  await requireExpert(db, userId);
  const sum = (sql: string) => count(db, sql, { userId });
  const balance = await payable(db, userId);
  const paidOut = await sum("SELECT COALESCE(-SUM(amount_minor), 0) AS n FROM gcode_ledger WHERE user_id = :userId::numeric AND type = 'PAYOUT'");
  const onTheWay = await sum(OPEN);
  const upcoming = await sum(
    `SELECT COALESCE(SUM(ROUND(e.in_escrow_minor * (100 - b.fee_pct) / 100)), 0) AS n
       FROM v_gcode_booking_escrow e JOIN gcode_bookings b ON b.id = e.booking_id
      WHERE e.expert_id = :userId::numeric AND e.in_escrow_minor > 0 AND b.status IN ('SCHEDULED', 'PENDING', 'COMPLETED')`,
  );
  // the batch runs on Mondays
  const today = todayIst(Date.now());
  const weekday = new Date(`${today}T00:00:00Z`).getUTCDay();
  const nextBatchOn = addDays(today, ((8 - weekday) % 7) || 7);

  const { rows: payouts } = await db.query<{
    id: number; amount_minor: number; status: string; method: string; upi_masked: string | null; account_last4: string | null;
    created_at: Date; paid_at: Date | null; utr: string | null;
  }>(
    `SELECT id, amount_minor, status, method, upi_masked, account_last4, created_at, paid_at, utr
       FROM gcode_payouts WHERE user_id = :userId::numeric ORDER BY id DESC LIMIT 20`,
    { userId },
  );

  // what has been paid out covers released sessions oldest first
  const { rows: released } = await db.query<{ booking_id: number; net: number }>(
    `SELECT booking_id, SUM(amount_minor) AS net FROM gcode_ledger
      WHERE user_id = :userId::numeric AND type = 'RELEASED' AND booking_id IS NOT NULL
      GROUP BY booking_id ORDER BY MIN(created_at), booking_id`,
    { userId },
  );
  const state = new Map<number, string>();
  let running = 0;
  for (const r of released) {
    running += Number(r.net);
    state.set(r.booking_id, running <= paidOut ? "paid" : "available");
  }

  const { rows: sessions } = await db.query<{
    id: number; start_at: Date; completed_at: Date | null; service_title: string; fee_pct: number; who: string; gross: number; released: number;
  }>(
    `SELECT b.id, b.start_at, b.completed_at, b.service_title, b.fee_pct, u.full_name AS who,
            (SELECT COALESCE(SUM(amount_minor), 0) FROM gcode_ledger WHERE booking_id = b.id AND type = 'HELD') AS gross,
            (SELECT COUNT(*) FROM gcode_ledger WHERE booking_id = b.id AND type = 'RELEASED') AS released
       FROM gcode_bookings b JOIN gcode_users u ON u.user_id = b.requester_id
      WHERE b.expert_id = :userId::numeric
        AND EXISTS (SELECT 1 FROM gcode_ledger WHERE booking_id = b.id AND type = 'HELD')
        AND NOT EXISTS (SELECT 1 FROM gcode_ledger WHERE booking_id = b.id AND type = 'REFUNDED')
        AND NOT EXISTS (SELECT 1 FROM gcode_refunds WHERE booking_id = b.id)
      ORDER BY b.start_at DESC, b.id DESC LIMIT 50`,
    { userId },
  );

  return {
    paymentsEnabled: await paymentsEnabled(db),
    hasAccount: (await sum("SELECT COUNT(*) AS n FROM gcode_payout_accounts WHERE user_id = :userId::numeric")) > 0,
    availableMinor: Math.max(balance - onTheWay, 0),
    onTheWayMinor: onTheWay,
    upcomingMinor: upcoming,
    paidOutMinor: paidOut,
    minPayoutMinor: MIN_MINOR,
    lifetimeNetMinor: await sum("SELECT COALESCE(SUM(amount_minor), 0) AS n FROM gcode_ledger WHERE user_id = :userId::numeric AND type = 'RELEASED'"),
    nextBatchOn,
    payouts: payouts.map((r) => ({
      id: r.id,
      ref: `PO-${r.created_at.getUTCFullYear()}-${String(r.id).padStart(5, "0")}`,
      amountMinor: r.amount_minor,
      status: r.status,
      to: r.method === "UPI" ? r.upi_masked : `Bank account ending ${r.account_last4}`,
      createdAt: iso(r.created_at),
      paidAt: iso(r.paid_at),
      utr: r.utr,
      note:
        r.status === "FAILED"
          ? "The transfer did not go through. Check your payout details. The money will be included in the next payout."
          : null,
    })),
    sessions: sessions.map((r) => {
      const status = Number(r.released) > 0 ? state.get(r.id) : "pending";
      const gross = Number(r.gross);
      const fee = Math.round((gross * r.fee_pct) / 100);
      return {
        bookingId: r.id,
        startAt: iso(r.start_at),
        serviceTitle: r.service_title,
        requesterName: r.who,
        grossMinor: gross,
        feeMinor: fee,
        netMinor: gross - fee,
        status,
        ...(status === "pending" && r.completed_at ? { releasesOn: iso(new Date(r.completed_at.getTime() + HOLD_DAYS * DAY)) } : {}),
      };
    }),
  };
}

/** The Monday batch: one payout per expert who has enough, and none already on the way. */
export async function createBatch(db: Tx): Promise<number> {
  if (!(await paymentsEnabled(db))) return 0;
  const { rows } = await db.query<Account & Record<string, unknown>>(
    "SELECT user_id::text AS user_id, method, holder_name, beneficiary_id, upi_masked, account_last4 FROM gcode_payout_accounts",
  );
  let made = 0;
  for (const a of rows) {
    const available = Math.max((await payable(db, a.user_id)) - (await count(db, OPEN, { userId: a.user_id })), 0);
    if (available < MIN_MINOR) continue;
    made += await db.execute(
      `INSERT INTO gcode_payouts (user_id, amount_minor, status, method, holder_name, beneficiary_id, upi_masked, account_last4, batch_on)
       VALUES (:userId::numeric, :amount, 'REQUESTED', :method, :name, :beneficiary, :upi, :last4, :day) ON CONFLICT DO NOTHING`,
      {
        userId: a.user_id,
        amount: available,
        method: a.method,
        name: a.holder_name,
        beneficiary: a.beneficiary_id,
        upi: a.upi_masked,
        last4: a.account_last4,
        day: todayIst(Date.now()),
      },
    );
  }
  return made;
}

export async function pending(db: Tx, serverKey: string | undefined) {
  checkServerKey("PAYMENT_SERVER_KEY", serverKey);
  const { rows } = await db.query<{ id: number; amount_minor: number; status: string; method: string; beneficiary_id: string }>(
    "SELECT id, amount_minor, status, method, beneficiary_id FROM gcode_payouts WHERE status IN ('REQUESTED', 'PROCESSING') AND attempts < 6 ORDER BY id LIMIT 20",
  );
  return rows.map((r) => ({
    payoutId: r.id,
    transferKey: `GCP${r.id}`,
    amountMinor: r.amount_minor,
    mode: r.status === "REQUESTED" ? "create" : "check",
    ...(r.status === "REQUESTED" ? { method: r.method, beneficiaryId: r.beneficiary_id } : {}),
  }));
}

interface Payout {
  id: number;
  user_id: string;
  amount_minor: number;
  status: string;
}

const lockPayout = async (db: Tx, id: number) => {
  const p = await db.queryOne<Payout & Record<string, unknown>>(
    "SELECT id, user_id::text AS user_id, amount_minor, status FROM gcode_payouts WHERE id = :id FOR UPDATE",
    { id },
  );
  if (!p) throw missing("Payout not found");
  return p;
};

/** The money left: it comes off the balance. The "payout sent" email needs a mail sender (see notify.ts). */
async function finishPaid(db: Tx, p: Payout, utr: string | null, gatewayRef: string | null): Promise<void> {
  await db.execute(
    `UPDATE gcode_payouts SET status = 'PAID', utr = substr(COALESCE(:utr, utr), 1, 40), gateway_ref = substr(COALESCE(:ref, gateway_ref), 1, 64),
            paid_at = now(), last_error = NULL, updated_at = now() WHERE id = :id`,
    { utr, ref: gatewayRef, id: p.id },
  );
  await db.execute(
    "INSERT INTO gcode_ledger (booking_id, user_id, type, amount_minor, payout_id) VALUES (NULL, :userId::numeric, 'PAYOUT', :amount, :id) ON CONFLICT DO NOTHING",
    { userId: p.user_id, amount: -p.amount_minor, id: p.id },
  );
}

export async function report(db: Tx, serverKey: string | undefined, payoutId: number, body: Body) {
  checkServerKey("PAYMENT_SERVER_KEY", serverKey);
  const p = await lockPayout(db, payoutId);
  if (p.status === "PAID" || p.status === "FAILED") return { ok: true };
  const status = text(body, "status")?.trim().toUpperCase();
  const ref = text(body, "gatewayRef");
  const error = text(body, "error");
  if (status === "SUCCESS") await finishPaid(db, p, text(body, "utr"), ref);
  else if (status === "PENDING") {
    await db.execute(
      "UPDATE gcode_payouts SET status = 'PROCESSING', gateway_ref = substr(COALESCE(:ref, gateway_ref), 1, 64), last_error = NULL, updated_at = now() WHERE id = :id",
      { ref, id: p.id },
    );
  } else if (status === "FAILED") {
    await db.execute("UPDATE gcode_payouts SET status = 'FAILED', last_error = :error, updated_at = now() WHERE id = :id", {
      error: (error ?? "The transfer failed").slice(0, 1000),
      id: p.id,
    });
  } else {
    await db.execute("UPDATE gcode_payouts SET attempts = attempts + 1, last_error = :error, updated_at = now() WHERE id = :id", {
      error: (error ?? "The transfer call failed").slice(0, 1000),
      id: p.id,
    });
  }
  return { ok: true };
}

/** A transfer made by hand. No route calls this yet: it is for the admin portal. */
export async function markPaidByHand(db: Tx, payoutId: number, utr: string) {
  const ref = trim(utr);
  if (ref === null || ref.length < 6) throw invalid("Give the bank reference (UTR)");
  const p = await lockPayout(db, payoutId);
  if (p.status === "PAID") return;
  if (p.status === "FAILED") throw conflict("This payout failed; its money is back in the available balance");
  await finishPaid(db, p, ref, null);
}
