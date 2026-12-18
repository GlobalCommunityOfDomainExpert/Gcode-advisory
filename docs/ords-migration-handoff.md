# ORDS -> node-oracledb migration: handoff (Phase 1 in progress)

> **2026-12-17: ORDS removed.** `ords()` no longer makes HTTP calls and `DB_DIRECT` / `ORDS_BASE_URL` are gone; the database is the only backend. Domains are being rewritten into `src/server/modules/` (notifications, directory, slots done). Table grants: `docs/sql/app-user/`. The notes below are history.

Branch `feature/oracle-direct` (from `dev`). Not committed. Decisions: shared auth tables stay; email stays on APEX_MAIL; E2E against the local Docker DB; Vercel.

## Finding
The browser never called ORDS. Only the Next server did, through `ords()` (`src/lib/server/ords.ts`). So Phase 1 swaps that transport.

## Done (Phase 1, non-auth)
- `src/infrastructure/database/` copied from Gcode-Events (Thin mode, pool, UTC session, ORA-20xxx -> APPLICATION_ERROR). Added a `clob` OUT bind.
- `src/server/db/routes.ts` GENERATED from `user_ords_handlers` (60 handlers: bookings, directory incl. guest, notifications, payments, payouts, profiles, services).
- `src/server/db/direct.ts` matches path -> route, binds path/query/body/token/server key, runs the handler PL/SQL, maps SQLCODE to the same status and message.
- `ords()` uses it only when `DB_DIRECT=true` and a route is ported; otherwise ORDS as before.
- Verified locally: 52 GET/error calls byte-identical to ORDS; booking lifecycle through the app (create, accept, quote, cancel, notifications, prefs); wrapper ran from a node session (v$sql).

## Done (auth, following Gcode-Events)
- `src/server/auth/token.ts`: sign/verify the session token in AUTH_PKG's shape (iss GCODE, aud GCODE_FRONTEND, HS256, 7 days) with `jose`.
- `src/server/auth/accounts.ts`: AUTH_PKG's sign_in, sign_up, verify_otp, select_stakeholder, request/reset password as SQL on GCODE_USERS / PENDING_USERS / PASSWORD_RESETS. Same messages and statuses. Email still `gcode_email_api` (APEX_MAIL).
- `src/lib/server/auth-backend.ts`: routes call it; `DB_DIRECT=true` -> SQL, otherwise ORDS as before.
- `session.ts`: with DB_DIRECT the cookie signature is verified in Next (forged/expired cookies are signed out before any query).
- **AUTH_SECRET must equal AUTH_PKG's signing key** (local: `LOCAL_ONLY_JWT_KEY_NOT_THE_PRODUCTION_ONE`, set in .env.local). Check production before enabling DB_DIRECT there.
- Verified locally: test-accounts-e2e (22 checks: guest claim, no duplicates, mixed-case email), forgot/reset round trip, forged cookies rejected, booking lifecycle with the Next-signed token (DB resolve_user still re-checks it).

## Not ported
OAuth/Google login and phone OTP (`oauth-login`, `phone-otp`, `verify-phone-otp`, `guest-otp`, `create-password`, `request-password-reset`): the advisory app never calls them. `GET profiles/files/:key` (profile photo URLs still point at ORDS).

## Open
- Regenerate `routes.ts` from PRODUCTION handlers before release (local stack may differ).
- Production: DB user needs EXECUTE on the same packages the ORDS schema uses; check `DB_POOL_MAX` against the session cap shared with ORDS/APEX.
- Old `local-stack/test-s8|s10-e2e` search for "Local Expert", which no longer exists in the local data; they also predate the `/advisory` base path.
- Pre-existing lint errors: `rescue-dialog.tsx`, `call/[slug]/page.tsx:79` (impure `Date.now()`).
- Phase 2 (PL/SQL -> TypeScript): not started; order proposed in chat (directory first, payments last).

## 2026-12-17: Postgres port started (branch feature/profile-postgres)

- Ported: schema and data copy (`scripts/postgres/from-oracle.mjs`), directory, slots, notifications, profile/account/files. Profile is Postgres only; Oracle still runs GCODE_PROFILE_API.
- Not ported: booking, payments, rescue, reschedule, extend, meetings, ratings, policy, payouts, notification sending, the 2 jobs. These pages fail on Postgres.
- `memberSince` differs from Oracle by the client time zone offset; Postgres reads the stored value as UTC.
- Schema was built from the local Oracle only. Check it against UAT/production before use.

## 2026-12-17: Postgres port finished for the app's domains (commit b9a5c9d, not pushed)

Ported to TypeScript (Postgres only; Oracle keeps PL/SQL): booking, payments, rescue,
reschedule, extend, meetings, ratings/feedback, policy, payouts, notification records,
the two scheduled jobs and the remaining views.

Checks:
- Parity with PL/SQL: 233 answers compared, 2 differ, both expected (photo URL form;
  no "ORA-20102:" prefix in a stored event note). Rows of all 13 tables matched.
  Ran before the trailing-slash path fix.
- Six simultaneous bookings of one slot: one 201, five 409.
- tsc, eslint, vitest (340 passed), next build: pass.
- Browser: free booking, accept, call page, payouts, dashboard, bell.
- Cron routes over HTTP: 404 without the secret, 200 with it.

Not verified: paid flow in the browser (payments off locally), real Cashfree/Zoho/VideoSDK,
payout report success path, marking a payout paid, rescue picker layout.

Needed before go-live:
- Postgres host; check schema against UAT/prod (built from local Oracle only).
- Scheduler: /api/cron/bookings every 5 minutes, /api/cron/payouts Monday 10:00 IST,
  with Authorization: Bearer CRON_SECRET.
- Env: PAYMENT_SERVER_KEY, MEETING_SERVER_KEY, CRON_SECRET.
- A mail sender. Notification emails stay PENDING; the payout-sent email is not sent.
- Admin routes for resolving a report and marking a payout paid (functions exist, no route).
- Not ported: OTP email/WhatsApp packages (registration, not this app).
- Oracle side still needs UAT/prod grant scripts and the role patch.
