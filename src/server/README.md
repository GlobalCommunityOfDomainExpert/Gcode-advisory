# Server (business layer)

Advisory follows Gcode-Events' layout (`Gcode-Events/src/server/README.md`). New and migrated domains use the Events-style
API under `/api/v1`; the older hand-written routes under `/api/*` are being moved one domain at a time and then removed.

```
Browser  ──fetch──▶  src/app/api/v1/**/route.ts     HTTP only
   (src/lib/api/client.ts)    │ route({ auth, params, query, body, rateLimit }, fn)
                              ▼
                     src/server/modules/<domain>/
                       <domain>.service.ts           business rules; throws AppError
                       <domain>.repository.ts        all SQL (only file using the DB)
                       <domain>.mapper.ts            DB row → API shape
                       <domain>.schemas.ts           zod contract, shared with the browser
                              │
                              ▼
                     src/infrastructure/database      vendor-neutral DB client (shared db package)
```

## Rules

1. **Routes are thin.** Parse, check auth, call one service function, return. No SQL, no business rules. Always wrap
   with `route()` from `src/server/http/handler.ts` (the same file as in Gcode-Events).
2. **Only repositories touch the database.** `createXRepository(source = standalone)`; multi-statement writes run in
   `transaction()` from `src/server/db/transaction.ts` and pass `within(tx)` to the repository.
3. **Identity comes from the session, never the body.** Use `user` from the `route()` context (`{ userId, role,
   fullName, email }`). Don't accept `user_id`, `owner_id`, `created_by` etc. from the client.
4. **`*.schemas.ts` is the contract.** No `server-only` import, so `src/lib/**` and client components can import its types
   and zod schemas.
5. **Server components call services directly** — no HTTP round-trip to our own API.
6. **Public writes are rate limited.** Any public route that sends email, checks a secret or stores user content gets
   `rateLimit: [perIp(...), perEmail(...)]` (`src/server/rate-limit/rate-limit.ts`). Over the limit → 429 `RATE_LIMITED`
   with `Retry-After`.
7. **Both databases.** Every route and repository runs on Oracle and on Postgres (`DB_DRIVER`). Write portable SQL
   (`FETCH FIRST n ROWS ONLY`, `CURRENT_TIMESTAMP`, `CAST`, named binds); where the two can't share one statement, branch
   inside the repository on `isPostgres()` (`src/server/db/dialect.ts`). No driver-only routes.

## Wire format

| Case    | Status  | Body                                                           |
| ------- | ------- | -------------------------------------------------------------- |
| Success | 200/201 | `{ "data": … }`                                                |
| List    | 200     | `{ "data": [...], "page": { limit, offset, total, hasMore } }` |
| No body | 204     | —                                                              |
| Error   | 4xx/5xx | `{ "error": { "code", "message", "details?" } }`               |

- JSON keys are camelCase; `null` is sent, never omitted. User ids are strings.
- Codes: `BAD_REQUEST`, `VALIDATION` (zod issues in `details`), `UNAUTHENTICATED`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`,
  `RATE_LIMITED` (+ `Retry-After`), `UNAVAILABLE`, `INTERNAL` (logged, generic message).
- Browser side: `v1Request<T>()` / `v1RequestPage<T>()` from `src/lib/api/client.ts` (as in Gcode-Events) unwrap the
  envelope and throw `ApiError`.
