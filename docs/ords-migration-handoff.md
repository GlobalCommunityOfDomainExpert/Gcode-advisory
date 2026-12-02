# ORDS -> node-oracledb migration: handoff (Phase 1 in progress)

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
