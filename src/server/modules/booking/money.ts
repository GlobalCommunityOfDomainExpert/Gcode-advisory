import { randomUUID } from "node:crypto";
import {
  ANSWER_HOURS, checkServerKey, conflict, count, DAY, findBooking, HOLD_DAYS, HOUR, invalid, iso, isParty, MINUTE, missing, setting,
  type Body, type Booking, type Tx, num, text,
} from "./core";
import { notify } from "./notify";
import { getBooking } from "./view";

// Money: GCODE_BOOKING_PAYMENTS_API and MARK_PAID of GCODE_BOOKING_API. Nothing here calls a gateway; the Next
// server does (src/lib/server/payments.ts) and reports back. GCODE_LEDGER is append-only and each entry lands once.

interface Payment {
  id: number;
  booking_id: number;
  gateway: string;
  gateway_order_id: string;
  payment_session_id: string | null;
  gateway_payment_id: string | null;
  amount_minor: number;
  currency: string;
  status: string;
  expires_at: Date;
  paid_at: Date | null;
}

interface Refund {
  id: number;
  booking_id: number;
  amount_minor: number;
  reason: string;
  status: string;
  attempts: number;
  due_by: Date;
  updated_at: Date;
}

const PAYMENT = `SELECT id, booking_id, gateway, gateway_order_id, payment_session_id, gateway_payment_id, amount_minor, currency, status, expires_at, paid_at
    FROM gcode_booking_payments`;

const payment = (db: Tx, where: string, binds: Record<string, string | number>) =>
  db.queryOne<Payment & Record<string, unknown>>(`${PAYMENT} WHERE ${where}`, binds);

async function gatewayMode(db: Tx): Promise<"STUB" | "CASHFREE" | "NONE"> {
  const v = (await setting(db, "PAYMENT_GATEWAY"))?.trim().toUpperCase();
  return v === "STUB" || v === "CASHFREE" ? v : "NONE";
}

const orderJson = (p: Payment) => ({
  orderId: p.gateway_order_id,
  bookingId: p.booking_id,
  gateway: p.gateway,
  amountMinor: p.amount_minor,
  currency: p.currency.trim(),
  status: p.status,
  paymentSessionId: p.payment_session_id,
  expiresAt: iso(p.expires_at),
});

const awaitingPayment = (b: Booking) => b.status === "PENDING_PAYMENT" && b.expires_at !== null && b.expires_at.getTime() > Date.now();

/** What the server needs to create the order at the gateway: it has no order yet. */
async function intent(db: Tx, b: Booking) {
  const earlier = await count(db, "SELECT COUNT(*) AS n FROM gcode_booking_payments WHERE booking_id = :id", { id: b.id });
  const u = await db.queryOne<{ full_name: string; email: string; phone: string | null }>(
    "SELECT full_name, email, phone FROM gcode_users WHERE user_id = :userId::numeric",
    { userId: b.requester_id },
  );
  const digits = (u?.phone ?? "").replace(/[^0-9]/g, "");
  return {
    needsOrder: true,
    gateway: "CASHFREE",
    bookingId: b.id,
    orderId: `GCB${b.id}N${earlier + 1}`,
    amountMinor: b.price_minor,
    currency: "INR",
    expiresAt: iso(b.expires_at),
    // the gateway insists on a phone number
    customer: { id: `U${b.requester_id}`, name: u?.full_name, email: u?.email, phone: digits.length >= 10 ? digits.slice(-10) : "9999999999" },
  };
}

async function insertOrder(db: Tx, b: Booking, gateway: string, orderId: string, sessionId: string): Promise<void> {
  await db.execute(
    `INSERT INTO gcode_payment_orders_cf (purpose, booking_id, gateway, cf_order_id, payment_session_id, quantity, amount, original_amount, currency, status, expires_on)
     VALUES ('BOOKING', :bookingId, :gateway, :orderId, :sessionId, 1, :amount, :original, 'INR', 'CREATED', :expires)
     ON CONFLICT DO NOTHING`,
    { bookingId: b.id, gateway, orderId, sessionId, amount: b.price_minor, original: b.price_minor, expires: b.expires_at },
  );
}

export async function createOrder(db: Tx, bookingId: number, userId: string) {
  const b = await findBooking(db, bookingId, true);
  if (!b || b.requester_id !== userId) throw missing();
  if (!awaitingPayment(b)) throw conflict("This booking is not waiting for payment");
  const mode = await gatewayMode(db);
  if (mode === "NONE") throw conflict("Payments are not available yet");
  const open = await payment(db, "booking_id = :id AND status = 'CREATED' AND gateway = :mode", { id: b.id, mode });
  if (open) return orderJson(open);
  if (mode === "CASHFREE") return intent(db, b);
  const orderId = `STUB_${randomUUID().replace(/-/g, "")}`;
  await insertOrder(db, b, "STUB", orderId, "stub-session");
  return orderJson((await payment(db, "gateway_order_id = :orderId", { orderId }))!);
}

export async function recordOrder(db: Tx, serverKey: string | undefined, body: Body) {
  checkServerKey("PAYMENT_SERVER_KEY", serverKey);
  const bookingText = text(body, "bookingId");
  const orderId = text(body, "orderId");
  const sessionId = text(body, "sessionId");
  if ((await gatewayMode(db)) !== "CASHFREE") throw conflict("Cashfree is not switched on");
  if (!orderId || !bookingText || !/^[0-9]{1,15}$/.test(bookingText) || !new RegExp(`^GCB${bookingText}N[0-9]{1,3}$`).test(orderId)) {
    throw invalid("Bad order id");
  }
  if (!sessionId || sessionId.length > 500) throw invalid("Bad payment session");
  const b = await findBooking(db, Number(bookingText), true);
  if (!b) throw missing();
  if (!awaitingPayment(b)) throw conflict("This booking is not waiting for payment");
  const open = await payment(db, "booking_id = :id AND status = 'CREATED'", { id: b.id });
  if (open) return orderJson(open);
  await insertOrder(db, b, "CASHFREE", orderId, sessionId);
  const saved = await payment(db, "gateway_order_id = :orderId AND booking_id = :id", { orderId, id: b.id });
  if (!saved) throw new Error("order id already used");
  return orderJson(saved);
}

/** A paid booking goes to the expert, and is announced only now. */
async function markPaid(db: Tx, bookingId: number): Promise<void> {
  const changed = await db.execute(
    `UPDATE gcode_bookings SET status = 'PENDING', expires_at = LEAST(now() + make_interval(hours => ${ANSWER_HOURS}), start_at), updated_at = now()
      WHERE id = :id AND status = 'PENDING_PAYMENT' AND expires_at > now()`,
    { id: bookingId },
  );
  if (!changed) throw conflict("This booking is not waiting for payment");
  await notify(db, bookingId, "REQUEST_SENT");
  await notify(db, bookingId, "NEW_REQUEST");
}

async function ledger(db: Tx, bookingId: number, userId: string | null, type: string, amount: number): Promise<void> {
  await db.execute(
    "INSERT INTO gcode_ledger (booking_id, user_id, type, amount_minor) VALUES (:bookingId, :userId::numeric, :type, :amount) ON CONFLICT DO NOTHING",
    { bookingId, userId, type, amount },
  );
}

/** Queues the refund of a paid booking, once. Null when nothing was paid. */
export async function requestRefund(db: Tx, bookingId: number, reason: string, amountMinor: number | null = null): Promise<number | null> {
  const p = await payment(db, "booking_id = :id AND status = 'PAID'", { id: bookingId });
  if (!p) return null;
  const existing = await db.queryOne<{ id: number }>("SELECT id FROM gcode_refunds WHERE booking_id = :id", { id: bookingId });
  if (existing) return existing.id;
  const amount = amountMinor ?? p.amount_minor;
  if (amount <= 0 || amount > p.amount_minor) throw invalid("The refund must be more than nothing and not more than was paid");
  const row = await db.queryOne<{ id: number }>(
    `INSERT INTO gcode_refunds (payment_id, booking_id, amount_minor, reason, status, due_by)
     VALUES (:paymentId, :bookingId, :amount, :reason, 'INITIATED', now() + interval '7 days') RETURNING id`,
    { paymentId: p.id, bookingId, amount, reason: reason.slice(0, 40) },
  );
  return row!.id;
}

async function settlePaid(db: Tx, orderId: string, gatewayPaymentId: string | null): Promise<void> {
  const p = await payment(db, "gateway_order_id = :orderId FOR UPDATE", { orderId });
  if (!p) throw missing("Payment order not found");
  if (p.status === "PAID") return;
  await db.execute(
    `UPDATE gcode_booking_payments SET status = 'PAID', paid_at = now(), failure_reason = NULL, updated_at = now(),
            gateway_payment_id = COALESCE(:paymentId, gateway_payment_id) WHERE id = :id`,
    { paymentId: gatewayPaymentId, id: p.id },
  );
  const b = (await findBooking(db, p.booking_id, true))!;
  const inTime = awaitingPayment(b);
  if (inTime) await markPaid(db, b.id);
  await ledger(db, b.id, b.expert_id, "HELD", p.amount_minor);
  // paid after the 15 minutes ran out: the slot may be gone, so the money goes back
  if (!inTime) await requestRefund(db, b.id, "PAID_AFTER_EXPIRY");
}

async function settleFailed(db: Tx, orderId: string, reason: string): Promise<void> {
  await db.execute(
    "UPDATE gcode_booking_payments SET status = 'FAILED', failure_reason = :reason, updated_at = now() WHERE gateway_order_id = :orderId AND status = 'CREATED'",
    { reason: reason.slice(0, 1000), orderId },
  );
}

export async function stubConfirm(db: Tx, orderId: string, userId: string, outcome: string | null) {
  const out = outcome?.trim().toUpperCase();
  if ((await gatewayMode(db)) !== "STUB") throw conflict("The test gateway is switched off");
  if (out !== undefined && out !== "SUCCESS" && out !== "FAILURE") throw invalid("outcome must be SUCCESS or FAILURE");
  const row = await db.queryOne<{ booking_id: number; requester: string }>(
    `SELECT pa.booking_id, b.requester_id::text AS requester FROM gcode_booking_payments pa JOIN gcode_bookings b ON b.id = pa.booking_id
      WHERE pa.gateway_order_id = :orderId AND pa.gateway = 'STUB'`,
    { orderId },
  );
  if (!row || row.requester !== userId) throw missing("Payment order not found");
  if (out === "SUCCESS") await settlePaid(db, orderId, `STUBPAY_${randomUUID().replace(/-/g, "").slice(0, 16)}`);
  else await settleFailed(db, orderId, "Declined by the test gateway");
  return getBooking(db, row.booking_id, userId);
}

/** The expert's share of a finished session, less the platform fee, becomes payable. */
async function releaseBooking(db: Tx, bookingId: number): Promise<void> {
  const b = await findBooking(db, bookingId, true);
  if (!b) throw missing();
  if (b.status !== "COMPLETED") throw conflict("Only a completed session can be released");
  const held = await count(db, "SELECT COALESCE(SUM(amount_minor), 0) AS n FROM gcode_ledger WHERE booking_id = :id AND type = 'HELD'", { id: b.id });
  if (held === 0) throw conflict("Nothing is held for this booking");
  if (await count(db, "SELECT COUNT(*) AS n FROM gcode_ledger WHERE booking_id = :id AND type IN ('RELEASED', 'REFUNDED')", { id: b.id })) {
    throw conflict("This booking has already been released or refunded");
  }
  if (await count(db, "SELECT COUNT(*) AS n FROM gcode_refunds WHERE booking_id = :id", { id: b.id })) {
    throw conflict("A refund is in progress for this booking");
  }
  const fee = Math.round((held * b.fee_pct) / 100);
  if (held - fee > 0) await ledger(db, b.id, b.expert_id, "RELEASED", held - fee);
  if (fee > 0) await ledger(db, b.id, null, "FEE", fee);
}

/** A late cancellation keeps part of the money: split it between the expert and the platform, once. */
export async function releaseCancelKept(db: Tx, bookingId: number): Promise<void> {
  const b = await findBooking(db, bookingId, true);
  const kept = b?.cancel_kept_minor ?? 0;
  if (!b || b.status !== "CANCELLED" || kept <= 0) return;
  if (await count(db, "SELECT COUNT(*) AS n FROM gcode_ledger WHERE booking_id = :id AND type IN ('RELEASED', 'FEE')", { id: b.id })) return;
  if (await count(db, "SELECT COUNT(*) AS n FROM gcode_refunds WHERE booking_id = :id AND status <> 'CREDITED'", { id: b.id })) return;
  if (!(await count(db, "SELECT COUNT(*) AS n FROM gcode_ledger WHERE booking_id = :id AND type = 'HELD'", { id: b.id }))) return;
  const gross = Math.round((kept * (b.cancel_provider_pct ?? 0)) / 100);
  const net = gross - Math.round((gross * b.fee_pct) / 100);
  if (net > 0) await ledger(db, b.id, b.expert_id, "RELEASED", net);
  if (kept - net > 0) await ledger(db, b.id, null, "FEE", kept - net);
}

async function applyRefundStatus(db: Tx, refundId: number, status: string | null, gatewayRefundId: string | null, error: string | null) {
  const r = await db.queryOne<Refund & Record<string, unknown>>(
    "SELECT id, booking_id, amount_minor, status, attempts FROM gcode_refunds WHERE id = :id FOR UPDATE",
    { id: refundId },
  );
  if (!r) throw missing("Refund not found");
  if (r.status === "CREDITED") return;
  const v = status?.trim().toUpperCase();
  const binds = { id: r.id };
  if (v === "SUCCESS") {
    if (await count(db, "SELECT COUNT(*) AS n FROM gcode_ledger WHERE booking_id = :id AND type = 'RELEASED'", { id: r.booking_id })) {
      throw conflict("The money has already been released to the expert");
    }
    const b = (await findBooking(db, r.booking_id))!;
    await db.execute(
      `UPDATE gcode_refunds SET status = 'CREDITED', gateway_refund_id = COALESCE(:ref, gateway_refund_id), last_error = NULL,
              next_attempt_at = NULL, updated_at = now() WHERE id = :id`,
      { ...binds, ref: gatewayRefundId },
    );
    await ledger(db, r.booking_id, b.expert_id, "REFUNDED", -r.amount_minor);
    await notify(db, r.booking_id, "REFUND_CREDITED");
  } else if (v === "PENDING" || v === "ONHOLD") {
    await db.execute(
      `UPDATE gcode_refunds SET status = 'PROCESSED', gateway_refund_id = COALESCE(:ref, gateway_refund_id), last_error = NULL,
              next_attempt_at = now() + interval '10 minutes', updated_at = now() WHERE id = :id`,
      { ...binds, ref: gatewayRefundId },
    );
  } else if (v === "CANCELLED") {
    await db.execute(
      "UPDATE gcode_refunds SET status = 'FAILED', attempts = 99, last_error = :error, next_attempt_at = NULL, updated_at = now() WHERE id = :id",
      { ...binds, error: (error ?? "The gateway cancelled this refund").slice(0, 1000) },
    );
  } else {
    // try again later, waiting longer each time
    await db.execute(
      `UPDATE gcode_refunds SET status = CASE WHEN status = 'PROCESSED' THEN 'PROCESSED' ELSE 'FAILED' END,
              attempts = attempts + 1, last_error = :error,
              next_attempt_at = now() + make_interval(mins => LEAST(360, 5 * power(2, LEAST(attempts, 6)))::int), updated_at = now()
        WHERE id = :id`,
      { ...binds, error: (error ?? "The refund call failed").slice(0, 1000) },
    );
  }
}

export async function reportRefund(db: Tx, serverKey: string | undefined, refundId: number, body: Body) {
  checkServerKey("PAYMENT_SERVER_KEY", serverKey);
  await applyRefundStatus(db, refundId, text(body, "status"), text(body, "gatewayRefundId"), text(body, "error"));
  return { ok: true };
}

export async function pendingRefunds(db: Tx, serverKey: string | undefined) {
  checkServerKey("PAYMENT_SERVER_KEY", serverKey);
  const { rows } = await db.query<{ id: number; amount_minor: number; reason: string; gateway_refund_id: string | null; gateway_order_id: string }>(
    `SELECT rf.id, rf.amount_minor, rf.reason, rf.gateway_refund_id, pa.gateway_order_id
       FROM gcode_refunds rf JOIN gcode_booking_payments pa ON pa.id = rf.payment_id
      WHERE pa.gateway = 'CASHFREE' AND rf.status <> 'CREDITED' AND rf.attempts < 8
        AND (rf.next_attempt_at IS NULL OR rf.next_attempt_at <= now())
      ORDER BY rf.id LIMIT 20`,
  );
  return rows.map((r) => ({
    refundId: r.id,
    refundKey: `GCR${r.id}`,
    orderId: r.gateway_order_id,
    amountMinor: r.amount_minor,
    reason: r.reason,
    mode: r.gateway_refund_id === null ? "create" : "check",
  }));
}

/** After a session: release the expert's share once the hold is over, or refund a no-show. */
export async function settleMoney(db: Tx, bookingId: number): Promise<void> {
  const b = await findBooking(db, bookingId);
  if (!b || b.status !== "COMPLETED" || b.outcome === null) return;
  if (!(await payment(db, "booking_id = :id AND status = 'PAID'", { id: b.id }))) return;
  const done = await count(
    db,
    `SELECT (SELECT COUNT(*) FROM gcode_ledger WHERE booking_id = :id AND type IN ('RELEASED', 'REFUNDED'))
          + (SELECT COUNT(*) FROM gcode_refunds WHERE booking_id = :id) AS n`,
    { id: b.id },
  );
  if (done > 0) return;
  if (b.outcome === "ATTENDED" || b.outcome === "REQUESTER_NO_SHOW") {
    if (await count(db, "SELECT COUNT(*) AS n FROM gcode_reports WHERE booking_id = :id AND status = 'OPEN'", { id: b.id })) return;
    if (b.completed_at && b.completed_at.getTime() > Date.now() - HOLD_DAYS * DAY) return;
    await releaseBooking(db, b.id);
  } else if ((await requestRefund(db, b.id, b.outcome)) !== null) {
    await notify(db, b.id, "REFUND_NO_SHOW");
  }
}

const REASON_LABELS: Record<string, string> = {
  DECLINED: "The expert declined the request",
  CANCELLED: "The session was cancelled",
  NO_RESPONSE: "The expert did not answer in time",
  PAID_AFTER_EXPIRY: "The payment arrived after the time was released",
  EXPERT_NO_SHOW: "The expert did not join the session",
  BOTH_NO_SHOW: "Nobody joined the session",
};

export async function receipt(db: Tx, bookingId: number, viewer: string) {
  const b = await findBooking(db, bookingId);
  if (!b || !isParty(b, viewer)) throw missing();
  const p = await payment(db, "booking_id = :id AND status = 'PAID'", { id: b.id });
  if (!p) throw missing("There is no payment for this booking");
  const { rows: names } = await db.query<{ id: string; name: string }>(
    "SELECT user_id::text AS id, full_name AS name FROM gcode_users WHERE user_id IN (:rq::numeric, :ex::numeric)",
    { rq: b.requester_id, ex: b.expert_id },
  );
  const nameOf = (id: string) => names.find((n) => n.id === id)?.name;
  const rf = await db.queryOne<Refund & Record<string, unknown>>(
    "SELECT amount_minor, status, reason, due_by, updated_at FROM gcode_refunds WHERE booking_id = :id",
    { id: b.id },
  );
  const credited = rf?.status === "CREDITED";

  const o: Record<string, unknown> = {
    receiptNo: `GCR-${String(p.id).padStart(6, "0")}`,
    bookingId: b.id,
    role: b.expert_id === viewer ? "expert" : "requester",
    serviceTitle: b.service_title,
    durationMin: b.duration_min,
    startAt: iso(b.start_at),
    expertName: nameOf(b.expert_id),
    requesterName: nameOf(b.requester_id),
    amountMinor: p.amount_minor,
    currency: p.currency.trim(),
    paidAt: iso(p.paid_at),
    gateway: p.gateway,
    paymentRef: p.gateway_payment_id,
    bookingStatus: b.status,
  };
  if (rf) {
    o.refund = {
      amountMinor: rf.amount_minor,
      status: credited ? "DONE" : "IN_PROGRESS",
      reason: rf.reason,
      reasonLabel: REASON_LABELS[rf.reason] ?? "Refund",
      dueBy: iso(rf.due_by),
      creditedAt: credited ? iso(rf.updated_at) : null,
    };
  }
  if (b.expert_id === viewer) {
    const fee = Math.round((p.amount_minor * b.fee_pct) / 100);
    const released = await count(db, "SELECT COUNT(*) AS n FROM gcode_ledger WHERE booking_id = :id AND type = 'RELEASED'", { id: b.id });
    const state = rf ? "REFUNDED" : released ? "RELEASED" : "HELD";
    const earning: Record<string, unknown> = { feePct: b.fee_pct, feeMinor: fee, netMinor: p.amount_minor - fee, settlement: state };
    if (state === "HELD") {
      if (b.completed_at) earning.releasesOn = iso(new Date(b.completed_at.getTime() + HOLD_DAYS * DAY));
      earning.holdDays = HOLD_DAYS;
    }
    o.earning = earning;
  }
  o.status = !rf ? "PAID" : credited ? "REFUNDED" : "REFUND_PENDING";
  return o;
}

/** A gateway event (webhook, or our own status check). Each event id is acted on once. */
export async function paymentEvent(db: Tx, serverKey: string | undefined, body: Body): Promise<{ result: string }> {
  checkServerKey("PAYMENT_SERVER_KEY", serverKey);
  const gateway = text(body, "gateway");
  const eventId = text(body, "eventId");
  const orderId = text(body, "orderId");
  const type = text(body, "type");
  const sigOk = text(body, "sigOk");
  const status = text(body, "status")?.trim().toUpperCase() ?? null;
  const paymentId = text(body, "paymentId");
  const amount = num(body, "amountMinor");
  const refundRef = text(body, "refundRef");
  const error = text(body, "error");
  if ((gateway !== "STUB" && gateway !== "CASHFREE") || !eventId || eventId.length > 100) throw invalid("Bad event");

  const inserted = await db.queryOne<{ id: number }>(
    `INSERT INTO gcode_payment_events_cf (purpose, gateway, cf_event_id, cf_order_id, event_type, payload, signature_ok, processed)
     VALUES ('BOOKING', :gateway, :eventId, :orderId, :type, :payload, :sigOk, 'N') ON CONFLICT DO NOTHING RETURNING id`,
    {
      gateway,
      eventId,
      orderId: orderId?.slice(0, 64) ?? null,
      type: type?.slice(0, 60) ?? null,
      payload: text(body, "payload"),
      sigOk: sigOk === "Y" ? "Y" : "N",
    },
  );
  let id = inserted?.id;
  if (id === undefined) {
    const seen = await db.queryOne<{ id: number; processed: string }>(
      "SELECT id, processed FROM gcode_booking_payment_events WHERE gateway = :gateway AND gateway_event_id = :eventId",
      { gateway, eventId },
    );
    if (!seen) throw new Error("payment event vanished");
    if (seen.processed === "Y") return { result: "DUPLICATE" };
    id = seen.id;
  }
  const note = (processed: boolean, value: string | null) =>
    db.execute(
      `UPDATE gcode_booking_payment_events SET ${processed ? "processed = 'Y', " : ""}result_note = :note WHERE id = :id`,
      { note: value, id: id! },
    );
  if (sigOk !== "Y") {
    await note(false, "signature not valid, ignored");
    return { result: "IGNORED" };
  }

  await db.execute("SAVEPOINT before_event");
  try {
    let result = "OK";
    let why: string | null = null;
    if (refundRef !== null) {
      if (!/^GCR[0-9]{1,12}$/.test(refundRef)) throw invalid("Bad refund reference");
      await applyRefundStatus(db, Number(refundRef.slice(3)), status, paymentId, error);
    } else {
      const p = orderId === null ? null : await payment(db, "gateway_order_id = :orderId AND gateway = :gateway", { orderId, gateway });
      if (!p) {
        why = "unknown order";
        result = "IGNORED";
      } else if (status === "SUCCESS") {
        if (amount === null || amount !== p.amount_minor) {
          why = `amount mismatch: gateway ${amount ?? "none"}, order ${p.amount_minor}`;
          result = "MISMATCH";
        } else await settlePaid(db, p.gateway_order_id, paymentId);
      } else if (status === "FAILED" || status === "USER_DROPPED" || status === "CANCELLED") {
        await settleFailed(db, p.gateway_order_id, error ?? `The payment did not go through (${status})`);
      }
    }
    await note(true, why);
    return { result };
  } catch (err) {
    await db.execute("ROLLBACK TO SAVEPOINT before_event");
    await note(false, (err as Error).message.slice(0, 900));
    return { result: "ERROR" };
  }
}

export async function pendingOrders(db: Tx, serverKey: string | undefined) {
  checkServerKey("PAYMENT_SERVER_KEY", serverKey);
  const { rows } = await db.query<{ gateway_order_id: string; amount_minor: number }>(
    `SELECT gateway_order_id, amount_minor FROM gcode_booking_payments
      WHERE gateway = 'CASHFREE'
        AND ((status = 'CREATED' AND created_at <= now() - make_interval(secs => ${(2 * MINUTE) / 1000}))
          OR (status IN ('EXPIRED', 'FAILED') AND updated_at > now() - make_interval(secs => ${(3 * HOUR) / 1000})))
      ORDER BY id LIMIT 50`,
  );
  return rows.map((r) => ({ orderId: r.gateway_order_id, amountMinor: r.amount_minor }));
}
