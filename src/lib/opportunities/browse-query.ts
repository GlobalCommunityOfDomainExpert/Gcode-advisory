/** The browse page's address: what the filter chips write and the server page reads (as directory-query.ts does). */
export interface BrowseParams {
  q: string;
  type: string;
  workMode: string;
  domainId: string;
  cityId: string;
  experienceLevel: string;
  compType: string;
}

export const BROWSE_KEYS: (keyof BrowseParams)[] = ["q", "type", "workMode", "domainId", "cityId", "experienceLevel", "compType"];

export function browseHref(p: Partial<BrowseParams> & { page?: number }): string {
  const qs = new URLSearchParams();
  for (const k of BROWSE_KEYS) if (p[k]) qs.set(k, p[k] as string);
  if (p.page && p.page > 1) qs.set("page", String(p.page));
  const s = qs.toString();
  return s ? `/opportunities?${s}` : "/opportunities";
}
