export type {
  DirectoryFilters,
  DirectoryList,
  ExpertCard,
  ExpertPage,
  GuestDirectoryList,
  GuestExpertCard,
  GuestExpertProfile,
  PublicExpert,
  Review,
} from "../../../lib/booking/types";

export interface DirectoryParams {
  term: string | null;
  domain: string | null;
  location: string | null;
  service: string | null;
  bookableOnly: boolean;
  sort: "relevance" | "rating" | "price";
  priceMinMinor: number | null;
  priceMaxMinor: number | null;
  offset: number;
  limit: number;
}

/** Control characters out, cut to `max`, trimmed, lower case; empty means "no filter". */
function clean(value: string | null, max: number): string | null {
  if (!value) return null;
  const text = Array.from(value.replace(/\p{Cc}/gu, "")).slice(0, max).join("").replace(/^ +| +$/g, "").toLowerCase();
  return text || null;
}

const digits = (value: string | null, max: number): number | null => (value && new RegExp(`^[0-9]{1,${max}}$`).test(value) ? Number(value) : null);

/** Whole rupees in the URL, paise in the database. */
const paise = (value: string | null) => {
  const rupees = digits(value, 7);
  return rupees === null ? null : Math.min(rupees, 10_000_000) * 100;
};

/** The query string of /directory/experts and /directory/guest. Anything malformed is ignored, as the handlers did. */
export function parseDirectoryParams(q: URLSearchParams, guest = false): DirectoryParams {
  const sort = q.get("sort")?.toLowerCase();
  const offset = digits(q.get("page_skip"), guest ? 3 : 6) ?? 0;
  const limit = digits(q.get("page_len"), 3) ?? 12;
  return {
    term: clean(q.get("term"), 40),
    domain: clean(q.get("domain"), 100),
    location: clean(q.get("location"), 100),
    service: clean(q.get("service"), 100),
    bookableOnly: q.get("bookable") === "1",
    sort: sort === "rating" || sort === "price" ? sort : "relevance",
    priceMinMinor: paise(q.get("price_min")),
    priceMaxMinor: paise(q.get("price_max")),
    // signed-out visitors get three pages of twelve, no further
    offset: guest ? Math.min(offset, 24) : offset,
    limit: Math.min(Math.max(limit, 1), guest ? 12 : 50),
  };
}
