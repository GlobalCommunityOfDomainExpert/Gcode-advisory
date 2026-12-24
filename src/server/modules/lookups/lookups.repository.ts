import "server-only";
import type { BindParams } from "@/infrastructure/database";
import { standalone, type DbSource } from "@/server/db/transaction";

// Plain SQL for the opportunity vocabularies: gcode_cities, gcode_perks, gcode_study_fields, gcode_languages (new, see
// docs/sql/{postgres,oracle}/02_opportunities_2026-12-18.sql) and the shared gcode_domains / gcode_skills.
// Every statement here runs unchanged on Oracle and Postgres: named binds, FETCH FIRST, LIKE … ESCAPE, no FROM dual.

export type LookupKind = "domains" | "skills" | "cities" | "perks" | "studyFields" | "languages";

// Table and the condition a usable row meets. Identifiers come from this map only, never from input.
const SOURCES: Record<LookupKind, { table: string; usable: string }> = {
  domains: { table: "gcode_domains", usable: "1 = 1" },
  skills: { table: "gcode_skills", usable: "status = 'APPROVED'" },
  cities: { table: "gcode_cities", usable: "active = 'Y'" },
  perks: { table: "gcode_perks", usable: "active = 'Y'" },
  studyFields: { table: "gcode_study_fields", usable: "active = 'Y'" },
  languages: { table: "gcode_languages", usable: "active = 'Y'" },
};

export interface LookupRow {
  id: number;
  name: string;
  [key: string]: unknown;
}
export interface CityRow extends LookupRow {
  state: string;
}

/** `:p0, :p1, …` for an IN list, with the binds. */
export function inList(prefix: string, values: readonly (number | string)[]): { sql: string; binds: BindParams } {
  const binds: BindParams = {};
  const names = values.map((v, i) => {
    binds[`${prefix}${i}`] = v;
    return `:${prefix}${i}`;
  });
  return { sql: names.join(", "), binds };
}

/** A "%", "_" or backslash typed by the user matches literally (used with ESCAPE '\'). */
export const escapeLike = (s: string) => s.replace(/[\\%_]/g, "\\$&");

export function createLookupsRepository(source: DbSource = standalone) {
  async function plain(table: string): Promise<LookupRow[]> {
    const db = await source();
    const { rows } = await db.query<LookupRow>(
      `SELECT id, name FROM ${table} WHERE active = 'Y' ORDER BY sort_order, name`,
    );
    return rows;
  }

  return {
    async domains(): Promise<LookupRow[]> {
      const db = await source();
      const { rows } = await db.query<LookupRow>("SELECT id, name FROM gcode_domains ORDER BY sort_order, name");
      return rows;
    },

    async cities(): Promise<CityRow[]> {
      const db = await source();
      const { rows } = await db.query<CityRow>(
        "SELECT id, name, state FROM gcode_cities WHERE active = 'Y' ORDER BY sort_order, name",
      );
      return rows;
    },

    perks: () => plain("gcode_perks"),
    studyFields: () => plain("gcode_study_fields"),
    languages: () => plain("gcode_languages"),

    /** Up to 10 active cities whose name starts with the term (or with a word in it). */
    async searchCities(term: string): Promise<CityRow[]> {
      const db = await source();
      const t = escapeLike(term.toLowerCase());
      const { rows } = await db.query<CityRow>(
        `SELECT id, name, state FROM gcode_cities
          WHERE active = 'Y' AND (LOWER(name) LIKE :starts ESCAPE '\\' OR LOWER(name) LIKE :word ESCAPE '\\')
          ORDER BY sort_order, name
          FETCH FIRST 10 ROWS ONLY`,
        { starts: `${t}%`, word: `% ${t}%` },
      );
      return rows;
    },

    /** Up to 10 APPROVED skills whose name starts with the term (or with a word in it); prefix matches first. */
    async searchSkills(term: string): Promise<LookupRow[]> {
      const db = await source();
      const t = escapeLike(term.toLowerCase());
      const { rows } = await db.query<LookupRow>(
        `SELECT id, name FROM gcode_skills
          WHERE status = 'APPROVED' AND (LOWER(name) LIKE :starts ESCAPE '\\' OR LOWER(name) LIKE :word ESCAPE '\\')
          ORDER BY CASE WHEN LOWER(name) LIKE :starts ESCAPE '\\' THEN 0 ELSE 1 END, LOWER(name)
          FETCH FIRST 10 ROWS ONLY`,
        { starts: `${t}%`, word: `% ${t}%` },
      );
      return rows;
    },

    /** The ids from the list that exist and are usable (active; skills APPROVED). */
    async usableIds(kind: LookupKind, ids: readonly number[]): Promise<number[]> {
      if (ids.length === 0) return [];
      const { table, usable } = SOURCES[kind];
      const list = inList("id", ids);
      const db = await source();
      const { rows } = await db.query<{ id: number }>(
        `SELECT id FROM ${table} WHERE ${usable} AND id IN (${list.sql})`,
        list.binds,
      );
      return rows.map((r) => Number(r.id));
    },
  };
}

export type LookupsRepository = ReturnType<typeof createLookupsRepository>;
export const lookupsRepository = createLookupsRepository();
