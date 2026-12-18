import "server-only";

// Company and college suggestions for the profile's type-ahead. Only the typed words leave this server.
//  - colleges and universities: ROR, the Research Organization Registry (open, no key)
//  - companies and their logos: Brandfetch, when BRANDFETCH_CLIENT_ID is set; without it, names are simply typed

export interface OrganisationMatch {
  name: string;
  detail: string;
  logo?: string;
}

async function getJson(url: string): Promise<unknown> {
  const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
  if (!res.ok) throw new Error(`lookup answered ${res.status}`);
  return res.json();
}

interface RorItem {
  names?: { value: string; types: string[] }[];
  locations?: { geonames_details?: { name?: string; country_name?: string } }[];
}

async function schools(q: string): Promise<OrganisationMatch[]> {
  const data = (await getJson(`https://api.ror.org/v2/organizations?query=${encodeURIComponent(q)}`)) as { items?: RorItem[] };
  return (data.items ?? []).slice(0, 8).flatMap((item) => {
    const name = (item.names?.find((n) => n.types.includes("ror_display")) ?? item.names?.[0])?.value;
    const at = item.locations?.[0]?.geonames_details;
    return name ? [{ name, detail: [at?.name, at?.country_name].filter(Boolean).join(", ") }] : [];
  });
}

async function companies(q: string): Promise<OrganisationMatch[]> {
  const client = process.env.BRANDFETCH_CLIENT_ID;
  if (!client) return [];
  const data = (await getJson(`https://api.brandfetch.io/v2/search/${encodeURIComponent(q)}?c=${encodeURIComponent(client)}`)) as {
    name?: string | null;
    domain?: string;
    icon?: string | null;
  }[];
  return data.slice(0, 8).flatMap((b) => (b.name ? [{ name: b.name, detail: b.domain ?? "", ...(b.icon ? { logo: b.icon } : {}) }] : []));
}

export async function findOrganisations(kind: "company" | "school", q: string): Promise<OrganisationMatch[]> {
  try {
    return await (kind === "school" ? schools(q) : companies(q));
  } catch (err) {
    console.error("[lookups]", (err as Error).message);
    return [];
  }
}
