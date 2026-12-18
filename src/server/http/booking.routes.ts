import type { TransactionHandle } from "../db/transaction";
import { toId, type Body } from "../modules/booking/core";
import * as money from "../modules/booking/money";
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

// The calls still reached through backend() on Postgres: the profile page's reviews and the server's payment and payout
// reports (src/lib/server/payments.ts). Everything else moved to /api/v1 and calls the modules directly.
// The first match wins, so fixed paths come before ones with a parameter.
export const BOOKING_ROUTES: readonly Route[] = [
  route("GET", "/bookings/reviews", (tx, c) => view.reviews(tx, c.userId)),

  route("POST", "/payments/events", (tx, c) => money.paymentEvent(tx, c.serverKey, c.body()), "server"),
  route("POST", "/payments/orders", (tx, c) => money.recordOrder(tx, c.serverKey, c.body()), "server"),
  route("GET", "/payments/orders/pending", (tx, c) => money.pendingOrders(tx, c.serverKey), "server"),
  route("GET", "/payments/refunds/pending", (tx, c) => money.pendingRefunds(tx, c.serverKey), "server"),
  route("POST", "/payments/refunds/:id/report", (tx, c) => money.reportRefund(tx, c.serverKey, toId(c.param), c.body()), "server"),

  route("GET", "/payouts/pending", (tx, c) => payout.pending(tx, c.serverKey), "server"),
  route("POST", "/payouts/:id/report", (tx, c) => payout.report(tx, c.serverKey, toId(c.param), c.body()), "server"),
];
