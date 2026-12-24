import { z } from "zod";
import type { Completion, FileKind, ProfileDoc } from "../../../lib/profile/types";

// The API contract for the profile editor, the skills type-ahead and the account pause, shared with the browser (no
// server imports here). A section's own rules live in src/lib/profile/sections.ts (parseSection), because they depend on
// the caller's role: the body schema here only says "a JSON object", and the service applies the role's rules.

/** Every profile write answers with the saved profile, re-read from the database, and its completion. */
export interface ProfileView {
  profile: ProfileDoc;
  completion: Completion;
}

/** The private facts sign-up collected. Only the last four digits of the phone number ever leave. */
export interface Account {
  name: string;
  email: string;
  phoneLast4: string | null;
  phoneVerified: boolean;
  deactivated: boolean;
  memberSince: string;
}

export interface DeactivateResult {
  deactivated: boolean;
}

export interface SkillMatches {
  skills: string[];
}

/** Largest section body, as before (a full services tab with its weekly hours fits easily). */
export const SECTION_MAX_BYTES = 64 * 1024;

export const sectionParamsSchema = z.object({ section: z.string().max(40) });

export const sectionBodySchema = z.record(z.string(), z.unknown());

export const fileKindParamsSchema = z.object({ kind: z.string().max(20) });

/** POST /profile/files/:kind?name=<original file name>. The bytes are the raw body. */
export const fileQuerySchema = z.object({ name: z.string().max(400).optional() });

/** Upload limits per kind: what the bytes must be, and the words used when they aren't. */
export const FILE_RULES: Record<FileKind, { maxBytes: number; types: ("png" | "jpeg" | "pdf")[]; label: string }> = {
  photo: { maxBytes: 5 * 1024 * 1024, types: ["png", "jpeg"], label: "a JPG or PNG up to 5 MB" },
  banner: { maxBytes: 5 * 1024 * 1024, types: ["png", "jpeg"], label: "a JPG or PNG up to 5 MB" },
  logo: { maxBytes: 5 * 1024 * 1024, types: ["png", "jpeg"], label: "a JPG or PNG up to 5 MB" },
  deck: { maxBytes: 10 * 1024 * 1024, types: ["pdf"], label: "a PDF up to 10 MB" },
  resume: { maxBytes: 5 * 1024 * 1024, types: ["pdf"], label: "a PDF up to 5 MB" },
  brochure: { maxBytes: 10 * 1024 * 1024, types: ["pdf"], label: "a PDF up to 10 MB" },
  proof: { maxBytes: 5 * 1024 * 1024, types: ["pdf"], label: "a PDF up to 5 MB" },
  credential: { maxBytes: 5 * 1024 * 1024, types: ["pdf"], label: "a PDF up to 5 MB" },
};

/** The type-ahead term: control characters out, trimmed, at most 40 characters. Empty means "no lookup". */
export const skillsQuerySchema = z.object({
  q: z
    .string()
    .optional()
    .transform((q) =>
      (q ?? "")
        .replace(/[\u0000-\u001f\u007f]/g, "")
        .trim()
        .slice(0, 40),
    ),
});
