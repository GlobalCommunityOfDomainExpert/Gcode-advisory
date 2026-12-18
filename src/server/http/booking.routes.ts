import type { TransactionHandle } from "../db/transaction";
import { text, toId, type Body } from "../modules/booking/core";
import * as lifecycle from "../modules/booking/lifecycle";
import * as money from "../modules/booking/money";
import * as rescue from "../modules/booking/rescue";
import * as reschedule from "../modules/booking/reschedule";
import * as session from "../modules/booking/session";
import * as view from "../modules/booking/view";
import * as payout from "../modules/payout/payout";

// Booking, money and payout calls on Postgres: the same method, path, status and JSON as the PL/SQL
// blocks in src/server/db/routes.ts. Each call is one transaction.

export interface Call {
  userId: string;
  param: string;
  query: URLSearchParams;
  payload: string | undefined;
  body: () => Body;
  serverKey: string | undefined;
}

export interface Route {
  method: "GET" | "PUT" | "POST" | "DELETE";
  pattern: RegExp;
  /** "server" calls carry the server key instead of acting for a signed-in user. */
  auth: "user" | "server";
  status?: number;
  run: (tx: TransactionHandle, c: Call) => Promise<unknown>;
}

const route = (method: Route["method"], path: string, run: Route["run"], auth: Route["auth"] = "user", status?: number): Route => ({
  method,
  // ":x" is the one variable part of a path
  pattern: new RegExp(`^${path.replace(/:\w+/, "([^/]+)")}$`),
  auth,
  status,
  run,
});

type OnBooking = (tx: TransactionHandle, id: number, c: Call) => Promise<unknown>;
const booking = (method: Route["method"], action: string, run: OnBooking, auth: Route["auth"] = "user") =>
  route(method, `/bookings/:id${action}`, (tx, c) => run(tx, toId(c.param), c), auth);

const digits = (value: string | null, max: number, fallback: number) => (value && new RegExp(`^[0-9]{1,${max}}$`).test(value) ? Number(value) : fallback);

// the first match wins, so fixed paths come before ones with a parameter
export const BOOKING_ROUTES: readonly Route[] = [
  route("POST", "/bookings", (tx, c) => lifecycle.createBooking(tx, c.userId, c.body), "user", 201),
  route("GET", "/bookings/me", (tx, c) =>
    view.listBookings(tx, c.userId, c.query.get("view_as"), c.query.get("tab"), digits(c.query.get("page_skip"), 6, 0), digits(c.query.get("page_len"), 3, 25)),
  ),
  route("GET", "/bookings/reasons", (tx) => view.reasons(tx)),
  route("GET", "/bookings/reviews", (tx, c) => view.reviews(tx, c.userId)),
  route("GET", "/bookings/pending-attendance", (tx, c) => session.pendingAttendance(tx, c.serverKey), "server"),
  route("GET", "/bookings/call/:slug", (tx, c) => session.join(tx, c.param, c.userId)),
  route("GET", "/bookings/call/:slug/clock", (tx, c) => session.clock(tx, c.param, c.userId)),

  booking("GET", "", (tx, id, c) => view.getBooking(tx, id, c.userId)),
  booking("POST", "/accept", (tx, id, c) => lifecycle.accept(tx, id, c.userId)),
  booking("POST", "/decline", (tx, id, c) => lifecycle.decline(tx, id, c.userId, c.body())),
  booking("POST", "/cancel", (tx, id, c) => lifecycle.cancel(tx, id, c.userId, c.body())),
  booking("GET", "/cancel-quote", (tx, id, c) => lifecycle.quoteCancel(tx, id, c.userId)),
  booking("POST", "/extend", (tx, id, c) => session.extend(tx, id, c.userId)),
  booking("POST", "/pay", (tx, id, c) => money.createOrder(tx, id, c.userId)),
  booking("GET", "/receipt", (tx, id, c) => money.receipt(tx, id, c.userId)),
  booking("POST", "/rate", (tx, id, c) => session.rate(tx, id, c.userId, c.body())),
  booking("POST", "/report", (tx, id, c) => session.report(tx, id, c.userId, c.body())),
  booking("POST", "/reschedule", (tx, id, c) => reschedule.propose(tx, id, c.userId, c.body)),
  booking("POST", "/reschedule/accept", (tx, id, c) => reschedule.accept(tx, id, c.userId)),
  booking("POST", "/reschedule/decline", (tx, id, c) => reschedule.decline(tx, id, c.userId)),
  booking("POST", "/reschedule/withdraw", (tx, id, c) => reschedule.withdraw(tx, id, c.userId)),
  booking("GET", "/rescue", (tx, id, c) => rescue.options(tx, id, c.userId)),
  booking("POST", "/rescue/rebook", (tx, id, c) => rescue.rebook(tx, id, c.userId, c.body)),
  booking("POST", "/rescue/refund", (tx, id, c) => rescue.refundNow(tx, id, c.userId)),
  booking("POST", "/room", (tx, id, c) => session.setRoom(tx, c.serverKey, id, c.body()), "server"),
  booking("POST", "/attendance", (tx, id, c) => session.reportAttendance(tx, c.serverKey, id, c.body), "server"),

  route("POST", "/payments/events", (tx, c) => money.paymentEvent(tx, c.serverKey, c.body()), "server"),
  route("POST", "/payments/orders", (tx, c) => money.recordOrder(tx, c.serverKey, c.body()), "server"),
  route("GET", "/payments/orders/pending", (tx, c) => money.pendingOrders(tx, c.serverKey), "server"),
  route("GET", "/payments/refunds/pending", (tx, c) => money.pendingRefunds(tx, c.serverKey), "server"),
  route("POST", "/payments/refunds/:id/report", (tx, c) => money.reportRefund(tx, c.serverKey, toId(c.param), c.body()), "server"),
  route("POST", "/payments/:orderId/stub-confirm", (tx, c) => money.stubConfirm(tx, c.param, c.userId, text(c.body(), "outcome"))),

  route("GET", "/payouts/account", (tx, c) => payout.account(tx, c.userId)),
  route("PUT", "/payouts/account", (tx, c) => payout.saveAccount(tx, c.userId, c.serverKey, c.body())),
  route("GET", "/payouts/earnings", (tx, c) => payout.earnings(tx, c.userId)),
  route("GET", "/payouts/pending", (tx, c) => payout.pending(tx, c.serverKey), "server"),
  route("POST", "/payouts/:id/report", (tx, c) => payout.report(tx, c.serverKey, toId(c.param), c.body()), "server"),
];

