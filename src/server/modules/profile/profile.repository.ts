import "server-only";
import { isPostgres } from "../../db/dialect";
import { runDirect } from "../../db/direct";
import { AppError, type AppErrorCode } from "../../http/errors";
import type { Account } from "./profile.schemas";
import { profilePostgres } from "./profile.postgres";

// Every profile and account read or write, on either database:
//  - Postgres: GCODE_PROFILE_API in TypeScript (profile.postgres.ts).
//  - Oracle: the GCODE_PROFILE_API package itself, through the same PL/SQL blocks the old routes ran
//    (src/server/db/routes.ts), with its refusals turned into AppError (Events' README rule 2).
// The service never knows which one answered.

/** What the stored-file write takes: base64 bytes, or the address of a photo already in object storage. */
export interface FileBody {
  name: string;
  contentType: string;
  data?: string;
  url?: string;
}

const STATUS_CODE: Record<number, AppErrorCode> = {
  400: "BAD_REQUEST",
  401: "UNAUTHENTICATED",
  403: "FORBIDDEN",
  404: "NOT_FOUND",
  409: "CONFLICT",
};

/** USER_ID can be ~36 digits: quoted before parsing so no digit is lost (as backend() did). */
const BIG_ID_FIELDS = /("(?:user_id|sub)"\s*:\s*)(\d{15,})/g;

/** Runs one GCODE_PROFILE_API block as the caller and parses its JSON; a refusal becomes the matching AppError. */
async function plsql<T>(method: "GET" | "PUT" | "POST" | "DELETE", path: string, userId: string, body?: unknown): Promise<T> {
  const { getDatabase } = await import("../../../infrastructure/database");
  const res = await runDirect(getDatabase, { method, path, userId, body: body === undefined ? undefined : JSON.stringify(body) });
  if (!res) throw new Error(`no PL/SQL block for ${method} ${path.split("?")[0]}`);
  let data: unknown = null;
  try {
    data = JSON.parse(res.text.replace(BIG_ID_FIELDS, '$1"$2"'));
  } catch {
    /* not JSON */
  }
  const error = data && typeof data === "object" && "error" in data ? String((data as { error: unknown }).error) : null;
  if (res.status < 200 || res.status > 299 || error !== null) {
    const code = STATUS_CODE[res.status];
    // 5xx: runDirect has already logged the database message; say nothing more to the caller
    throw code ? new AppError(code, error ?? "Request failed") : new AppError("INTERNAL", "Something went wrong, please try again");
  }
  return data as T;
}

export function createProfileRepository() {
  return {
    /** The stored profile document, before normalizeDoc. */
    document(userId: string): Promise<unknown> {
      return isPostgres() ? profilePostgres.me(userId) : plsql("GET", "/profiles/me", userId);
    },

    async saveSection(userId: string, section: string, patch: Record<string, unknown>): Promise<void> {
      if (isPostgres()) await profilePostgres.save(userId, section, patch);
      else await plsql("PUT", `/profiles/me/${encodeURIComponent(section)}`, userId, patch);
    },

    async saveFile(userId: string, kind: string, file: FileBody): Promise<void> {
      const body = { ...file };
      if (isPostgres()) await profilePostgres.saveFile(userId, kind, body);
      else await plsql("PUT", `/profiles/me/files/${encodeURIComponent(kind)}`, userId, body);
    },

    async setPublished(userId: string, published: boolean): Promise<void> {
      if (isPostgres()) await profilePostgres.publish(userId, published);
      else await plsql(published ? "POST" : "DELETE", "/profiles/me/publish", userId, published ? {} : undefined);
    },

    account(userId: string): Promise<Account> {
      // memberSince is never null for a real user: sign-up stamps created_at
      return isPostgres() ? (profilePostgres.account(userId) as Promise<Account>) : plsql<Account>("GET", "/profiles/account", userId);
    },

    /** Pauses (false) or resumes (true) the account; returns the account as it now is. */
    setActive(userId: string, active: boolean): Promise<Account> {
      return isPostgres()
        ? (profilePostgres.setActive(userId, active) as Promise<Account>)
        : plsql<Account>(active ? "DELETE" : "POST", "/profiles/account/deactivate", userId, active ? undefined : {});
    },

    /** Approved skills for the type-ahead (the database caps them). */
    async searchSkills(userId: string, term: string): Promise<unknown> {
      return isPostgres() ? profilePostgres.skills(term) : plsql("GET", `/profiles/skills?term=${encodeURIComponent(term)}`, userId);
    },
  };
}

export type ProfileRepository = ReturnType<typeof createProfileRepository>;
