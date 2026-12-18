import "server-only";
import { completion, sectionsFor } from "../../../lib/profile/config";
import { fileKindsFor, normalizeDoc, parseSection } from "../../../lib/profile/sections";
import { ROLE_BY_NAME, type FileKind, type ProfileRole, type SectionId } from "../../../lib/profile/types";
import { photoStorageOn, uploadProfilePhoto } from "../../../lib/server/photo-storage";
import { AppError } from "../../http/errors";
import { MIME, safeName, sniff } from "./profile.files";
import { profilePostgres } from "./profile.postgres";
import { createProfileRepository, type ProfileRepository } from "./profile.repository";
import { FILE_RULES, type Account, type DeactivateResult, type ProfileView, type SkillMatches } from "./profile.schemas";

/** Who is asking, from the session (route() or a server component). Never from the request body. */
export interface ProfileUser {
  userId: string;
  role: string;
  fullName: string;
}

export interface PhotoStorage {
  on: () => boolean;
  upload: (bytes: Uint8Array, extension: "jpg" | "png", contentType: string) => Promise<string>;
}

const defaultStorage: PhotoStorage = { on: photoStorageOn, upload: uploadProfilePhoto };

/** The caller's profile role, or 403 when they have not chosen one yet. */
export function profileRole(user: ProfileUser): ProfileRole {
  const role = ROLE_BY_NAME[user.role];
  if (!role) throw AppError.forbidden("Finish choosing who you are first.");
  return role;
}

/**
 * A database step the person can only retry: whatever went wrong (a refusal included), they get the same words as
 * before the move to /api/v1, and the reason goes to the server log.
 */
async function orRetry<T>(step: Promise<T>, message: string): Promise<T> {
  try {
    return await step;
  } catch (err) {
    console.error("[profile]", message, (err as Error).message?.split("\n")[0]);
    throw new AppError("UNAVAILABLE", message);
  }
}

export function createProfileService(repo: ProfileRepository = createProfileRepository(), storage: PhotoStorage = defaultStorage) {
  /** The stored profile, normalised, with its completion. Throws when it can't be read. */
  async function read(user: ProfileUser, role: ProfileRole): Promise<ProfileView> {
    const profile = normalizeDoc(await repo.document(user.userId), role, user.fullName);
    return { profile, completion: completion(profile) };
  }

  /**
   * The publish gate, enforced here as well as in the database: a profile below 100% is never live.
   * Run after every write; if the write dropped completion, the profile is unpublished.
   */
  async function enforcePublishGate(user: ProfileUser, view: ProfileView): Promise<ProfileView> {
    if (!view.profile.published || view.completion.pct === 100) return view;
    await repo.setPublished(user.userId, false).catch((err: Error) => console.error("[profile] publish gate", err.message?.split("\n")[0]));
    return { profile: { ...view.profile, published: false }, completion: view.completion };
  }

  return {
    /** The signed-in user's profile and its completion. */
    async load(user: ProfileUser): Promise<ProfileView> {
      const role = profileRole(user);
      return orRetry(read(user, role), "Could not load your profile.");
    },

    /** Saves one tab. The body is checked against that tab's rules; nothing the browser says about completion is trusted. */
    async saveSection(user: ProfileUser, section: string, body: Record<string, unknown>): Promise<ProfileView> {
      const role = profileRole(user);
      if (!sectionsFor(role).includes(section as SectionId)) throw new AppError("NOT_FOUND", "Unknown section.");
      const parsed = parseSection(role, section as SectionId, body);
      if (!parsed.ok) throw AppError.badRequest(parsed.error);
      await orRetry(repo.saveSection(user.userId, section, parsed.patch as unknown as Record<string, unknown>), "Could not save. Please try again.");
      const saved = await orRetry(read(user, role), "Saved, but could not reload your profile.");
      // A save that drops completion below 100% takes a live profile down.
      return enforcePublishGate(user, saved);
    },

    /** Go live (refused below 100%, checked from the stored profile), or take the profile down (always allowed). */
    async setPublished(user: ProfileUser, publish: boolean): Promise<ProfileView> {
      const role = profileRole(user);
      if (publish) {
        const current = await orRetry(read(user, role), "Could not load your profile.");
        if (current.completion.pct < 100) {
          const left = current.completion.per.filter((p) => p.filled < p.total).length;
          throw new AppError("CONFLICT", `Finish ${left} more section${left === 1 ? "" : "s"} before you publish.`);
        }
      }
      await orRetry(repo.setPublished(user.userId, publish), publish ? "Could not publish. Please try again." : "Could not unpublish. Please try again.");
      return orRetry(read(user, role), publish ? "Published, but could not reload your profile." : "Unpublished, but could not reload your profile.");
    },

    /**
     * Stores one file for the profile. The profile photo goes to object storage when it is configured, and the database
     * keeps only its address; everything else is stored in the database.
     */
    async uploadFile(user: ProfileUser, kind: string, bytes: Uint8Array, fileName: string): Promise<ProfileView> {
      const role = profileRole(user);
      if (!fileKindsFor(role).includes(kind as FileKind)) throw new AppError("NOT_FOUND", "That upload isn’t part of your profile.");
      const rule = FILE_RULES[kind as FileKind];
      if (bytes.length === 0 || bytes.length > rule.maxBytes) throw AppError.badRequest(`Choose ${rule.label}.`);
      const type = sniff(bytes);
      if (!type || !rule.types.includes(type)) throw AppError.badRequest(`Choose ${rule.label}.`);

      const name = safeName(fileName, type === "jpeg" ? "jpg" : type);
      let url: string | undefined;
      if (kind === "photo" && type !== "pdf" && storage.on()) {
        url = await orRetry(storage.upload(bytes, type === "jpeg" ? "jpg" : "png", MIME[type]), "Could not upload the file. Please try again.");
      }
      await orRetry(
        repo.saveFile(user.userId, kind, { name, contentType: MIME[type], ...(url ? { url } : { data: Buffer.from(bytes).toString("base64") }) }),
        "Could not upload the file. Please try again.",
      );
      const saved = await orRetry(read(user, role), "Uploaded, but could not reload your profile.");
      return enforcePublishGate(user, saved);
    },

    /** Type-ahead for the skills field: up to 8 approved skills whose name (or a word in it) starts with `q`. */
    async searchSkills(user: ProfileUser, q: string): Promise<SkillMatches> {
      profileRole(user);
      if (!q) return { skills: [] };
      try {
        const found = await repo.searchSkills(user.userId, q);
        return { skills: Array.isArray(found) ? found.filter((s): s is string => typeof s === "string").slice(0, 8) : [] };
      } catch (err) {
        // the field falls back to its own suggestions
        console.error("[profile] skills", (err as Error).message?.split("\n")[0]);
        return { skills: [] };
      }
    },

    /** The account facts for the settings page. */
    account(userId: string): Promise<Account> {
      return repo.account(userId);
    },

    /** Pause the account (the profile is hidden, nobody can book it, sessions already booked stay), or resume it. */
    async setDeactivated(user: ProfileUser, deactivate: boolean): Promise<DeactivateResult> {
      profileRole(user);
      const account = await orRetry(
        repo.setActive(user.userId, !deactivate),
        deactivate ? "Could not deactivate. Please try again." : "Could not reactivate. Please try again.",
      );
      return { deactivated: account.deactivated };
    },
  };
}

/**
 * The legacy names src/server/http/ported.ts still calls (Postgres only, and no caller reaches them any more). They go when
 * Phase 3 removes ported.ts; nothing new should use them.
 */
const legacy = {
  me: profilePostgres.me,
  save: profilePostgres.save,
  saveFile: profilePostgres.saveFile,
  publish: profilePostgres.publish,
  setActive: profilePostgres.setActive,
  skills: profilePostgres.skills,
};

export const profileService = { ...createProfileService(), ...legacy };
