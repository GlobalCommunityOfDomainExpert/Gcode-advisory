import "server-only";
import { AppError } from "@/server/http/errors";
import type { CityItem, LookupItem, OpportunityFormLookups, OpportunityInput } from "@/server/modules/opportunities/opportunities.schemas";
import { lookupsRepository as repo, type LookupKind, type LookupRow } from "./lookups.repository";

// Vocabularies for the opportunity form and filters, and the check that every id a post uses is real and usable.

const item = (r: LookupRow): LookupItem => ({ id: Number(r.id), name: r.name });
const city = (r: LookupRow & { state: string }): CityItem => ({ id: Number(r.id), name: r.name, state: r.state });

export const lookupsService = {
  async opportunityForm(): Promise<OpportunityFormLookups> {
    const [domains, cities, perks, studyFields, languages] = await Promise.all([
      repo.domains(),
      repo.cities(),
      repo.perks(),
      repo.studyFields(),
      repo.languages(),
    ]);
    return {
      domains: domains.map(item),
      cities: cities.map(city),
      perks: perks.map(item),
      studyFields: studyFields.map(item),
      languages: languages.map(item),
    };
  },

  async skills(q: string | undefined): Promise<LookupItem[]> {
    if (!q) return [];
    return (await repo.searchSkills(q)).map(item);
  },

  async cities(q: string | undefined): Promise<CityItem[]> {
    if (!q) return [];
    return (await repo.searchCities(q)).map(city);
  },

  /**
   * Every lookup id in a post must exist and be usable (active; skills APPROVED). Unknown ids → 400 VALIDATION with
   * the offending ids per field in `details`.
   */
  async assertUsable(input: OpportunityInput): Promise<void> {
    const checks: [field: string, kind: LookupKind, ids: number[]][] = [
      ["primaryDomainId", "domains", [input.primaryDomainId]],
      ["domainIds", "domains", input.domainIds],
      ["skills", "skills", input.skills.map((s) => s.skillId)],
      ["cityIds", "cities", input.cityIds],
      ["perkIds", "perks", input.perkIds],
      ["studyFieldIds", "studyFields", input.studyFieldIds],
      ["languageIds", "languages", input.languageIds],
    ];
    const bad: Record<string, number[]> = {};
    await Promise.all(
      checks.map(async ([field, kind, ids]) => {
        if (ids.length === 0) return;
        const found = new Set(await repo.usableIds(kind, ids));
        const missing = ids.filter((id) => !found.has(id));
        if (missing.length) bad[field] = missing;
      }),
    );
    if (Object.keys(bad).length) throw new AppError("VALIDATION", "Some choices are unknown or no longer available", bad);
  },
};
